// @vitest-environment node

import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { hierarchyRows } from "../renderer/src/hierarchy";
import { PROJECTS_FILE, ProjectStore } from "./project-store";

let root: string | null = null;
afterEach(async () => {
  if (root) await rm(root, { recursive: true, force: true });
  root = null;
});

describe("ProjectStore", () => {
  it("keeps the project on a failed deletion write and supports retry", async () => {
    root = await mkdtemp(join(tmpdir(), "alpha-project-delete-fail-"));
    const store = new ProjectStore(root);
    await store.initialize();
    const project = await store.create({ name: "Keep", folder: root });
    const file = join(root, PROJECTS_FILE);
    const backup = `${file}.backup`;
    await rename(file, backup);
    await mkdir(file);
    await expect(store.delete(project.id)).rejects.toThrow();
    expect(store.get(project.id)).not.toBeNull();
    await rm(file, { recursive: true });
    await rename(backup, file);
    await store.delete(project.id);
    expect(store.list()).toEqual([]);
  });
  it("creates, renames, changes mode and reloads projects", async () => {
    root = await mkdtemp(join(tmpdir(), "alpha-projects-"));
    const store = new ProjectStore(root);
    await store.initialize();
    const project = await store.create({ name: "  Alpha Teste ", folder: join(root, "alpha") });
    expect(project).toMatchObject({ name: "Alpha Teste", folder: join(root, "alpha") });
    await expect(store.create({ name: "alpha teste", folder: root })).rejects.toThrow(
      /already exists/,
    );
    await expect(store.create({ name: "   ", folder: root })).rejects.toThrow(/required/);
    await store.setAutonomy(project.id, "manual");
    await store.setBudget(project.id, { turnsPerHour: 5, turnsPerDay: 50 });
    await expect(store.setBudget(project.id, { turnsPerHour: 10, turnsPerDay: 5 })).rejects.toThrow(
      /Invalid project budget/,
    );
    await store.rename(project.id, "Loja");

    const reopened = new ProjectStore(root);
    await reopened.initialize();
    expect(reopened.list()).toEqual([
      expect.objectContaining({
        name: "Loja",
        autonomy: "manual",
        budget: { turnsPerHour: 5, turnsPerDay: 50 },
      }),
    ]);
    await reopened.delete(project.id);
    expect(reopened.list()).toEqual([]);
    expect(JSON.parse(await readFile(join(root, PROJECTS_FILE), "utf8")).projects).toEqual([]);
  });

  it("refuses to overwrite an unreadable projects file", async () => {
    root = await mkdtemp(join(tmpdir(), "alpha-projects-"));
    await writeFile(
      join(root, PROJECTS_FILE),
      JSON.stringify({ version: 1, projects: [{ id: 1 }] }),
    );
    await expect(new ProjectStore(root).initialize()).rejects.toThrow(/refusing to overwrite/);
  });
});

describe("hierarchyRows", () => {
  it("orders bosses before their reports and survives cycles", () => {
    const rows = hierarchyRows([
      { id: "dev", reportsTo: "lead" },
      { id: "ceo", reportsTo: null },
      { id: "lead", reportsTo: "ceo" },
      { id: "qa", reportsTo: "lead" },
      { id: "orphan", reportsTo: "missing" },
      { id: "a", reportsTo: "b" },
      { id: "b", reportsTo: "a" },
    ]);
    expect(rows.map((row) => `${row.bot.id}:${row.depth}`)).toEqual([
      "ceo:0",
      "lead:1",
      "dev:2",
      "qa:2",
      "orphan:0",
      "a:0",
      "b:1",
    ]);
  });
});
