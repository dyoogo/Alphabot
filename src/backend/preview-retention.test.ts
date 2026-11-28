// @vitest-environment node
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  symlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  applyRetention,
  installOf,
  listInstalls,
  type PreviewInstall,
  planRetention,
} from "./preview-retention";

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((p) => rm(p, { recursive: true, force: true })));
});

async function previewRoot(names: string[]) {
  const base = await mkdtemp(join(tmpdir(), "alpha-retention-"));
  roots.push(base);
  const root = join(base, "Preview");
  await mkdir(root);
  for (const [index, name] of names.entries()) {
    await mkdir(join(root, name, "resources"), { recursive: true });
    await writeFile(join(root, name, "AlphaStudioAI.exe"), `exe ${name}`);
    const when = new Date(Date.UTC(2026, 10, 20 + index));
    await utimes(join(root, name), when, when);
  }
  return { base, root };
}

const install = (
  name: string,
  day: number,
  extra: Partial<PreviewInstall> = {},
): PreviewInstall => ({
  name,
  path: `C:/Preview/${name}`,
  modifiedMs: Date.UTC(2026, 10, day),
  bytes: 100,
  files: 1,
  largeFiles: {},
  ...extra,
});

describe("planRetention", () => {
  it("keeps the active install, running installs and one rollback copy", () => {
    const plan = planRetention(
      "C:/Preview",
      [install("a", 20), install("b", 21), install("c", 22), install("d", 23), install("e", 24)],
      { active: ["e"], running: ["b"] },
    );
    expect(Object.fromEntries(plan.decisions.map((d) => [d.name, d.action]))).toEqual({
      e: "keep",
      d: "keep",
      c: "remove",
      b: "keep",
      a: "remove",
    });
    expect(plan.decisions.find((d) => d.name === "d")?.reason).toContain("Rollback");
    expect(plan.removeBytes).toBe(200);
    expect(plan.keepBytes).toBe(300);
  });

  it("removes nothing when no active install is known", () => {
    const plan = planRetention("C:/Preview", [install("a", 20), install("b", 21)], {
      active: [],
      running: [],
    });
    expect(plan.decisions.every((d) => d.action === "keep")).toBe(true);
    expect(plan.warnings[0]).toContain("No shortcut");
  });

  it("reports large files duplicated across kept installs", () => {
    const model = { "resources/audio/ggml-base.bin": 147_951_465 };
    const plan = planRetention(
      "C:/Preview",
      [install("old", 20, { largeFiles: model }), install("new", 21, { largeFiles: model })],
      { active: ["new"], running: [] },
    );
    expect(plan.duplicates).toEqual([
      { file: "resources/audio/ggml-base.bin", bytes: 147_951_465, installs: ["new", "old"] },
    ]);
  });

  it("maps an executable path to its install folder only under the root", () => {
    expect(installOf("C:/Preview", "C:/Preview/v2/AlphaStudioAI.exe")).toBe("v2");
    expect(installOf("C:/Preview", "C:/Other/v2/AlphaStudioAI.exe")).toBeNull();
    expect(installOf("C:/Preview", "C:/Preview/v2/sub/AlphaStudioAI.exe")).toBeNull();
  });
});

describe("listInstalls and applyRetention on disk", () => {
  it("measures real folders, skips staging and links, and deletes only re-validated candidates", async () => {
    const { base, root } = await previewRoot(["v1", "v2", "v3", "v4"]);
    await mkdir(join(root, ".staging-v5"));
    const outside = join(base, "user-data");
    await mkdir(outside);
    await writeFile(join(outside, "bots.json"), "precious");
    let linked = true;
    try {
      // A junction inside an old install must not make deletion reach the target.
      await symlink(outside, join(root, "v1", "resources", "data-link"), "junction");
      await symlink(outside, join(root, "linked-install"), "junction");
    } catch {
      linked = false;
    }
    const { installs, skipped } = await listInstalls(root);
    expect(installs.map((i) => i.name).sort()).toEqual(["v1", "v2", "v3", "v4"]);
    expect(skipped).toContain(".staging-v5 (staging)");
    if (linked) expect(skipped).toContain("linked-install (not a real directory)");
    expect(installs.find((i) => i.name === "v4")?.files).toBe(1);

    const plan = planRetention(root, installs, { active: ["v4"], running: [] });
    expect(
      plan.decisions
        .filter((d) => d.action === "remove")
        .map((d) => d.name)
        .sort(),
    ).toEqual(["v1", "v2"]);
    // v2 starts running between planning and applying: it must be refused.
    const result = await applyRetention(plan, { active: ["v4"], running: ["v2"] });
    expect(result.removed).toEqual(["v1"]);
    expect(result.refused).toEqual([{ name: "v2", reason: "Became active or running." }]);
    expect((await readdir(root)).sort()).toEqual(
      [".staging-v5", "v2", "v3", "v4", ...(linked ? ["linked-install"] : [])].sort(),
    );
    expect(await readFile(join(outside, "bots.json"), "utf8")).toBe("precious");
  });

  it("refuses a candidate that was replaced by a link after planning", async () => {
    const { base, root } = await previewRoot(["v1", "v2", "v3"]);
    const plan = planRetention(root, (await listInstalls(root)).installs, {
      active: ["v3"],
      running: [],
    });
    const outside = join(base, "elsewhere");
    await mkdir(outside);
    await writeFile(join(outside, "keep.txt"), "keep");
    await rm(join(root, "v1"), { recursive: true });
    try {
      await symlink(outside, join(root, "v1"), "junction");
    } catch {
      return;
    }
    const result = await applyRetention(plan, { active: ["v3"], running: [] });
    expect(result.removed).toEqual([]);
    expect(result.refused[0]).toMatchObject({ name: "v1", reason: "Not a real directory." });
    expect(await readFile(join(outside, "keep.txt"), "utf8")).toBe("keep");
  });
});
