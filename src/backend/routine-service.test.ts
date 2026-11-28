// @vitest-environment node
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectSummary, RoutineRun } from "../shared/ipc";
import { RoutineService } from "./routine-service";

let root: string;
let project: ProjectSummary;
let service: RoutineService;
const changed = vi.fn();
const fixture = `const fs=require('node:fs');const {spawn}=require('node:child_process');
const step=process.argv[2];fs.appendFileSync('order.txt',step+'\\n');
const options=JSON.parse(fs.readFileSync('options.json','utf8'));
console.log('stdout '+step);console.error('stderr '+step);
if(options.change && step==='lint')fs.writeFileSync('package.json',JSON.stringify({scripts:{lint:'changed',build:'changed'}}));
if(options.noisy)process.stdout.write('x'.repeat(3*1024*1024));
if(options.child){const child=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});fs.writeFileSync('child.pid',String(child.pid));}
if(options.wait)setInterval(()=>{},1000);else process.exit(options.fail===step?7:0);`;
async function setup(timeout = 5000) {
  service = new RoutineService(
    join(root, "data"),
    (id) => (id === project.id ? project : null),
    changed,
    timeout,
  );
  await service.initialize();
  await service.setRunner(project.id, process.execPath);
}
async function launch(scripts: ("lint" | "build" | "test")[] = ["lint", "build"]) {
  return service.start({
    projectId: project.id,
    fingerprint: (await service.inspect(project.id)).fingerprint,
    scripts,
  });
}
async function done(id: string): Promise<RoutineRun> {
  let run: RoutineRun | undefined;
  await vi.waitFor(
    async () => {
      run = (await service.inspect(project.id)).runs.find((item) => item.id === id);
      expect(run?.status).not.toBe("running");
    },
    { timeout: 8000 },
  );
  return run as RoutineRun;
}
beforeEach(async () => {
  changed.mockReset();
  root = await mkdtemp(join(tmpdir(), "alpha-routines-"));
  const folder = join(root, "project with spaces");
  await mkdir(folder);
  project = { id: "project-a", name: "Synthetic", folder, createdAt: new Date().toISOString() };
  await writeFile(
    join(folder, "package.json"),
    JSON.stringify({
      scripts: { lint: "synthetic lint", test: "synthetic test", build: "synthetic build" },
    }),
  );
  await writeFile(join(folder, "run"), fixture);
  await writeFile(join(folder, "options.json"), "{}");
  await setup();
});
afterEach(async () => {
  await service?.close();
  await rm(root, { recursive: true, force: true });
});
describe.sequential("local routine service", () => {
  it("stops a manual routine and clears its project configuration on project removal", async () => {
    await writeFile(
      join(project.folder, "options.json"),
      JSON.stringify({ wait: true, child: true }),
    );
    const run = await launch();
    await vi.waitFor(() => expect(existsSync(join(project.folder, "child.pid"))).toBe(true));
    const pid = Number(await readFile(join(project.folder, "child.pid"), "utf8"));
    await service.removeProject(project.id);
    const inspection = await service.inspect(project.id);
    expect(inspection.runs).toEqual([]);
    expect(inspection.runner).toBeNull();
    expect(inspection.authorization).toBeNull();
    await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow());
    await expect(service.readLog(run.id, "lint")).rejects.toThrow("Unknown routine log");
  });
  it("executes in canonical order, captures real exits/logs and reloads history without rerunning", async () => {
    const run = await launch(["build", "lint"]);
    const result = await done(run.id);
    expect(result.status).toBe("passed");
    expect(result.steps.map((step) => step.exitCode)).toEqual([0, 0]);
    expect(await readFile(join(project.folder, "order.txt"), "utf8")).toBe("lint\nbuild\n");
    expect(await service.readLog(run.id, "lint")).toContain("stderr lint");
    const restarted = new RoutineService(
      join(root, "data"),
      (id) => (id === project.id ? project : null),
      changed,
    );
    await restarted.initialize();
    expect((await restarted.inspect(project.id)).runs[0].status).toBe("passed");
    await restarted.close();
    expect(await readFile(join(project.folder, "order.txt"), "utf8")).toBe("lint\nbuild\n");
    await expect(service.inspect("other")).rejects.toThrow("Unknown project");
    await expect(service.readLog("../escape", "lint")).rejects.toThrow("Unknown routine log");
  });
  it("stops on an actual nonzero exit and does not mark skipped build as passed", async () => {
    await writeFile(join(project.folder, "options.json"), JSON.stringify({ fail: "lint" }));
    const result = await done((await launch()).id);
    expect(result.status).toBe("failed");
    expect(result.steps[0].exitCode).toBe(7);
    expect(result.steps[1].status).toBe("skipped");
    expect(await readFile(join(project.folder, "order.txt"), "utf8")).toBe("lint\n");
  });
  it("rejects stale manifests, invalid steps and planning mode before execution", async () => {
    const inspected = await service.inspect(project.id);
    await writeFile(
      join(project.folder, "package.json"),
      JSON.stringify({ scripts: { lint: "new" } }),
    );
    await expect(
      service.start({
        projectId: project.id,
        fingerprint: inspected.fingerprint,
        scripts: ["lint"],
      }),
    ).rejects.toThrow("changed");
    const fingerprint = (await service.inspect(project.id)).fingerprint;
    await expect(
      service.start({ projectId: project.id, fingerprint, scripts: ["lint", "lint"] }),
    ).rejects.toThrow("valid");
    project.autonomy = "plan";
    await expect(launch(["lint"])).rejects.toThrow("planning mode");
    expect((await service.inspect(project.id)).runs).toEqual([]);
    expect(existsSync(join(project.folder, "order.txt"))).toBe(false);
  });
  it("detects scripts changed by a previous step before starting the next", async () => {
    await writeFile(join(project.folder, "options.json"), JSON.stringify({ change: true }));
    const result = await done((await launch()).id);
    expect(result.status).toBe("failed");
    expect(result.steps[1].error).toContain("scripts changed");
    expect(await readFile(join(project.folder, "order.txt"), "utf8")).toBe("lint\n");
  });
  it("serializes starts and cancels the actual process tree", async () => {
    await writeFile(
      join(project.folder, "options.json"),
      JSON.stringify({ wait: true, child: true }),
    );
    const fingerprint = (await service.inspect(project.id)).fingerprint;
    const first = service.start({ projectId: project.id, fingerprint, scripts: ["lint", "build"] });
    await expect(
      service.start({ projectId: project.id, fingerprint, scripts: ["test"] }),
    ).rejects.toThrow("already running");
    const run = await first;
    await vi.waitFor(() => expect(existsSync(join(project.folder, "child.pid"))).toBe(true));
    const childPid = Number(await readFile(join(project.folder, "child.pid"), "utf8"));
    await service.cancel(run.id);
    const result = await done(run.id);
    expect(result.status).toBe("cancelled");
    expect(result.steps[1].status).toBe("skipped");
    await vi.waitFor(() => expect(() => process.kill(childPid, 0)).toThrow());
  });
  it("times out without retrying and caps noisy logs", async () => {
    await service.close();
    await setup(300);
    await writeFile(
      join(project.folder, "options.json"),
      JSON.stringify({ wait: true, noisy: true }),
    );
    const run = await launch();
    const result = await done(run.id);
    expect(result.status).toBe("timed-out");
    expect(result.steps[0].truncated).toBe(true);
    expect(result.steps[0].output.length).toBeLessThanOrEqual(4000);
    expect(Buffer.byteLength(await service.readLog(run.id, "lint"))).toBeLessThan(
      2 * 1024 * 1024 + 100,
    );
    expect(result.steps[1].status).toBe("skipped");
  });
  it("marks persisted unfinished work interrupted without executing it", async () => {
    await service.close();
    const id = "01234567-1234-1234-1234-0123456789ab";
    await writeFile(
      join(root, "data", "routines", "state.json"),
      JSON.stringify({
        version: 1,
        runners: {},
        runs: [
          {
            id,
            projectId: project.id,
            folder: project.folder,
            startedAt: new Date().toISOString(),
            finishedAt: null,
            status: "running",
            steps: [
              {
                id: "lint",
                command: "synthetic",
                status: "running",
                exitCode: null,
                output: "",
                truncated: false,
              },
              {
                id: "build",
                command: "synthetic",
                status: "pending",
                exitCode: null,
                output: "",
                truncated: false,
              },
            ],
          },
        ],
      }),
    );
    service = new RoutineService(
      join(root, "data"),
      (id) => (id === project.id ? project : null),
      changed,
    );
    await service.initialize();
    const run = (await service.inspect(project.id)).runs[0];
    expect(run.status).toBe("interrupted");
    expect(run.steps.map((step) => step.status)).toEqual(["interrupted", "skipped"]);
    expect(existsSync(join(project.folder, "order.txt"))).toBe(false);
  });
  it("refuses execution when evidence cannot be saved and releases the start lock", async () => {
    const statePath = join(root, "data", "routines", "state.json");
    await rm(statePath);
    await mkdir(statePath);
    await expect(launch()).rejects.toThrow();
    expect(existsSync(join(project.folder, "order.txt"))).toBe(false);
    expect((await service.inspect(project.id)).runs).toEqual([]);
    await rm(statePath, { recursive: true });
    const run = await launch();
    expect((await done(run.id)).status).toBe("passed");
  });

  it("honors cancellation during preparation without launching a command", async () => {
    const run = await launch();
    await service.cancel(run.id);
    expect((await done(run.id)).status).toBe("cancelled");
    expect(existsSync(join(project.folder, "order.txt"))).toBe(false);
  });

  async function configureChief() {
    await service.close();
    service = new RoutineService(
      join(root, "data"),
      (id) => (id === project.id ? project : null),
      changed,
      5000,
      (projectId, botId) => projectId === project.id && botId === "chief",
    );
    await service.initialize();
  }
  async function grant(limit = 3) {
    const inspection = await service.inspect(project.id);
    await service.authorize({
      projectId: project.id,
      chiefBotId: "chief",
      fingerprint: inspection.fingerprint,
      scripts: ["build", "lint"],
      maxRunsPerHour: limit,
    });
  }
  it("requires an explicit persisted grant, executes once per request and omits successful logs from model results", async () => {
    await configureChief();
    await expect(service.startApproved(project.id, "chief", "first")).rejects.toThrow("authorize");
    await grant();
    await expect(service.startApproved(project.id, "worker", "first")).rejects.toThrow("chief");
    const run = await service.startApproved(project.id, "chief", "first");
    const result = await service.chiefResult(project.id, "chief", run.id, 5000);
    expect(result.run?.status).toBe("passed");
    expect(result.run?.steps.map((step) => step.exitCode)).toEqual([0, 0]);
    expect(JSON.stringify(result)).not.toContain("stdout");
    expect((await service.startApproved(project.id, "chief", "first")).id).toBe(run.id);
    expect(await readFile(join(project.folder, "order.txt"), "utf8")).toBe("lint\nbuild\n");
    const inspection = await service.inspect(project.id);
    expect(inspection.authorizationValid).toBe(true);
    expect(inspection.runs[0].actorBotId).toBe("chief");
    await configureChief();
    expect((await service.inspect(project.id)).authorizationValid).toBe(true);
    expect((await service.startApproved(project.id, "chief", "first")).id).toBe(run.id);
  });
  it("persists hourly limits across restarts and does not reset them on reauthorization", async () => {
    await configureChief();
    await grant(1);
    const run = await service.startApproved(project.id, "chief", "one");
    await done(run.id);
    await configureChief();
    await grant(1);
    await expect(service.startApproved(project.id, "chief", "two")).rejects.toThrow("hourly");
    expect(await readFile(join(project.folder, "order.txt"), "utf8")).toBe("lint\nbuild\n");
  });
  it("invalidates grants when the reviewed manifest or runner changes", async () => {
    await configureChief();
    await grant();
    await writeFile(
      join(project.folder, "package.json"),
      JSON.stringify({ name: "changed", scripts: { lint: "new", build: "new" } }),
    );
    expect((await service.inspect(project.id)).authorizationValid).toBe(false);
    await expect(service.startApproved(project.id, "chief", "changed")).rejects.toThrow(
      "authorization",
    );
    expect(existsSync(join(project.folder, "order.txt"))).toBe(false);
  });
  it("revokes a chief's active process tree and retains revocation on restart", async () => {
    await configureChief();
    await grant();
    await writeFile(
      join(project.folder, "options.json"),
      JSON.stringify({ wait: true, child: true }),
    );
    const run = await service.startApproved(project.id, "chief", "active");
    await vi.waitFor(() => expect(existsSync(join(project.folder, "child.pid"))).toBe(true));
    const pid = Number(await readFile(join(project.folder, "child.pid"), "utf8"));
    await service.revoke(project.id);
    expect((await done(run.id)).status).toBe("cancelled");
    await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow());
    await configureChief();
    expect((await service.inspect(project.id)).authorization).toBeNull();
    await expect(service.startApproved(project.id, "chief", "again")).rejects.toThrow("authorize");
  });
  it("does not grant authority when persistence fails", async () => {
    await configureChief();
    const file = join(root, "data", "routines", "state.json");
    await rm(file);
    await mkdir(file);
    await expect(grant()).rejects.toThrow();
    expect((await service.inspect(project.id)).authorization).toBeNull();
    await expect(service.startApproved(project.id, "chief", "blocked")).rejects.toThrow(
      "authorize",
    );
    expect(existsSync(join(project.folder, "order.txt"))).toBe(false);
    await rm(file, { recursive: true });
    await service.setRunner(project.id, process.execPath);
  });
  it("bounds failure excerpts and labels them untrusted instead of forwarding complete logs", async () => {
    await configureChief();
    await grant();
    await writeFile(
      join(project.folder, "options.json"),
      JSON.stringify({ fail: "lint", noisy: true }),
    );
    const run = await service.startApproved(project.id, "chief", "failure");
    const result = await service.chiefResult(project.id, "chief", run.id, 5000);
    expect(result.run?.status).toBe("failed");
    expect(result.run?.steps[0].exitCode).toBe(7);
    expect(result.run?.steps[0].untrustedOutput?.length).toBeLessThanOrEqual(600);
    expect(result.run?.steps[1].status).toBe("skipped");
    expect(JSON.stringify(result).length).toBeLessThan(2500);
    expect(result.hint).toContain("untrusted");
  });
  it("prevents another project's chief from starting or reading a run", async () => {
    await service.close();
    const other = { ...project, id: "project-b" };
    service = new RoutineService(
      join(root, "data"),
      (id) => (id === project.id ? project : id === other.id ? other : null),
      changed,
      5000,
      (id, bot) =>
        (id === project.id && bot === "chief") || (id === other.id && bot === "other-chief"),
    );
    await service.initialize();
    await service.setRunner(other.id, process.execPath);
    const inspection = await service.inspect(other.id);
    const run = await service.start({
      projectId: other.id,
      fingerprint: inspection.fingerprint,
      scripts: ["lint"],
    });
    await expect(service.chiefResult(project.id, "chief", run.id, 0)).rejects.toThrow(
      "Unknown project routine",
    );
    await expect(service.startApproved(other.id, "chief", "wrong")).rejects.toThrow("chief");
    expect((await service.chiefResult(other.id, "other-chief", run.id, 5000)).run?.status).toBe(
      "passed",
    );
  });

  it("checks binary contents even when its path, size and timestamp stay unchanged", async () => {
    await configureChief();
    const fake = join(root, "synthetic-bun.exe");
    const time = new Date("2020-01-01T00:00:00Z");
    await writeFile(fake, "one");
    await utimes(fake, time, time);
    await service.setRunner(project.id, fake);
    await grant();
    await writeFile(fake, "two");
    await utimes(fake, time, time);
    expect((await service.inspect(project.id)).authorizationValid).toBe(true);
    await expect(service.startApproved(project.id, "chief", "changed-binary")).rejects.toThrow(
      "binary changed",
    );
    expect((await service.inspect(project.id)).authorization).toBeNull();
    expect(existsSync(join(project.folder, "order.txt"))).toBe(false);
  });

  const bun = resolve(".alpha-tools/node_modules/@oven/bun-windows-x64/bin/bun.exe");
  it.skipIf(!existsSync(bun))(
    "runs real Bun package scripts and lifecycle hooks without shell arguments from the renderer",
    async () => {
      await service.setRunner(project.id, bun);
      const command = `"${process.execPath.replaceAll("\\", "/")}" -e "console.log('actual script')"`;
      await writeFile(
        join(project.folder, "package.json"),
        JSON.stringify({
          scripts: { prelint: command, lint: command, postlint: command, build: command },
        }),
      );
      const inspection = await service.inspect(project.id);
      expect(inspection.scripts[0].before).toBe(command);
      const result = await done((await launch()).id);
      expect(result.status).toBe("passed");
      expect(
        (await service.readLog(result.id, "lint")).match(/actual script/g)?.length,
      ).toBeGreaterThanOrEqual(3);
    },
  );
});
