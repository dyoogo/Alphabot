import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  isProjectAutonomy,
  isProjectBudget,
  type ProjectAutonomy,
  type ProjectBudget,
  type ProjectSummary,
} from "../shared/ipc";
import { isRecord } from "./protocol";

/**
 * Projects group agents with their own folder and hierarchy, so several projects never mix.
 * Stored separately from bots.json; agents point to a project with BotSummary.projectId.
 */

interface StoredProjects {
  version: 1;
  projects: ProjectSummary[];
}

export const PROJECTS_FILE = "projects.json";
const MAX_PROJECTS = 200;

export class ProjectStore {
  readonly #path: string;
  #state: StoredProjects = { version: 1, projects: [] };
  #writes: Promise<void> = Promise.resolve();

  constructor(userDataPath: string) {
    this.#path = join(userDataPath, PROJECTS_FILE);
  }

  async initialize(): Promise<void> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(await readFile(this.#path, "utf8"));
    } catch (error) {
      if (isRecord(error) && error.code === "ENOENT") return;
      throw error;
    }
    if (
      !isRecord(parsed) ||
      parsed.version !== 1 ||
      !Array.isArray(parsed.projects) ||
      !parsed.projects.every(isProject)
    ) {
      throw new Error(
        "Project state is corrupt or from a newer Alpha Studio version; refusing to overwrite it.",
      );
    }
    this.#state = { version: 1, projects: parsed.projects.map((project) => ({ ...project })) };
  }

  list(): ProjectSummary[] {
    return this.#state.projects.map((project) => ({ ...project }));
  }

  get(id: string): ProjectSummary | null {
    const project = this.#state.projects.find((candidate) => candidate.id === id);
    return project ? { ...project } : null;
  }

  async create(input: { name: string; folder: string }): Promise<ProjectSummary> {
    const name = input.name.trim().slice(0, 80);
    if (!name) throw new Error("Project name is required.");
    if (this.#state.projects.length >= MAX_PROJECTS) throw new Error("Too many projects.");
    if (this.#state.projects.some((project) => project.name.toLowerCase() === name.toLowerCase())) {
      throw new Error(`A project named "${name}" already exists.`);
    }
    const project: ProjectSummary = {
      id: `project-${randomUUID()}`,
      name,
      folder: input.folder,
      createdAt: new Date().toISOString(),
    };
    this.#state.projects.push(project);
    await this.#persist();
    return { ...project };
  }

  async rename(id: string, name: string): Promise<ProjectSummary> {
    const project = this.#state.projects.find((candidate) => candidate.id === id);
    if (!project) throw new Error(`Unknown project: ${id}`);
    const trimmed = name.trim().slice(0, 80);
    if (!trimmed) throw new Error("Project name is required.");
    project.name = trimmed;
    await this.#persist();
    return { ...project };
  }

  async setAutonomy(id: string, autonomy: ProjectAutonomy): Promise<ProjectSummary> {
    const project = this.#state.projects.find((candidate) => candidate.id === id);
    if (!project) throw new Error(`Unknown project: ${id}`);
    if (!isProjectAutonomy(autonomy)) throw new Error("Unknown project mode.");
    project.autonomy = autonomy;
    await this.#persist();
    return { ...project };
  }

  async setBudget(id: string, budget: ProjectBudget): Promise<ProjectSummary> {
    const project = this.#state.projects.find((candidate) => candidate.id === id);
    if (!project) throw new Error(`Unknown project: ${id}`);
    if (!isProjectBudget(budget) || budget.turnsPerDay < budget.turnsPerHour) {
      throw new Error(
        "Invalid project budget (1-1000 per hour, 1-10000 per day, day >= hour, 1-50 agents).",
      );
    }
    project.budget = {
      turnsPerHour: budget.turnsPerHour,
      turnsPerDay: budget.turnsPerDay,
      ...(budget.maxAgents !== undefined ? { maxAgents: budget.maxAgents } : {}),
    };
    await this.#persist();
    return { ...project };
  }

  async delete(id: string): Promise<void> {
    const previous = this.#state.projects.find((project) => project.id === id);
    const index = this.#state.projects.findIndex((project) => project.id === id);
    const before = this.#state.projects.length;
    this.#state.projects = this.#state.projects.filter((project) => project.id !== id);
    if (this.#state.projects.length === before) throw new Error(`Unknown project: ${id}`);
    try {
      await this.#persist();
    } catch (error) {
      if (previous && !this.get(id)) this.#state.projects.splice(index, 0, previous);
      throw error;
    }
  }

  async flush(): Promise<void> {
    await this.#writes;
  }

  #persist(): Promise<void> {
    const text = `${JSON.stringify(this.#state, null, 2)}\n`;
    const path = this.#path;
    this.#writes = this.#writes
      .catch(() => undefined)
      .then(async () => {
        await mkdir(dirname(path), { recursive: true });
        const temporary = `${path}.${process.pid}.${randomUUID()}.tmp`;
        await writeFile(temporary, text, { encoding: "utf8", mode: 0o600 });
        await rename(temporary, path);
      });
    return this.#writes;
  }
}

function isProject(value: unknown): value is ProjectSummary {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.name === "string" &&
    typeof value.folder === "string" &&
    typeof value.createdAt === "string" &&
    (value.autonomy === undefined || isProjectAutonomy(value.autonomy)) &&
    (value.budget === undefined || isProjectBudget(value.budget))
  );
}
