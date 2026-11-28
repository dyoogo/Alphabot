import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { SkillSummary } from "../shared/ipc";
import { isRecord } from "./protocol";

/**
 * Reusable know-how ("skills") the user writes once and assigns to agents. Agents only see
 * each skill's name and description and load the full text with openbot.read_skill when a
 * task needs it, which keeps standing instructions short.
 */

interface StoredSkills {
  version: 1;
  skills: SkillSummary[];
}

export const SKILLS_FILE = "skills.json";
const MAX_SKILLS = 200;

export class SkillStore {
  readonly #path: string;
  #state: StoredSkills = { version: 1, skills: [] };
  #writes: Promise<void> = Promise.resolve();

  constructor(userDataPath: string) {
    this.#path = join(userDataPath, SKILLS_FILE);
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
      !Array.isArray(parsed.skills) ||
      !parsed.skills.every(isSkill)
    ) {
      throw new Error(
        "Skill state is corrupt or from a newer Alpha Studio version; refusing to overwrite it.",
      );
    }
    this.#state = { version: 1, skills: parsed.skills.map((skill) => ({ ...skill })) };
  }

  list(): SkillSummary[] {
    return this.#state.skills.map((skill) => ({ ...skill }));
  }

  get(id: string): SkillSummary | null {
    const skill = this.#state.skills.find((candidate) => candidate.id === id);
    return skill ? { ...skill } : null;
  }

  findByName(name: string): SkillSummary | null {
    const wanted = name.trim().toLowerCase();
    const skill = this.#state.skills.find((candidate) => candidate.name.toLowerCase() === wanted);
    return skill ? { ...skill } : null;
  }

  /** Creates a skill, or updates it when an id is given. */
  async save(input: {
    id?: string;
    name: string;
    description: string;
    content: string;
    source: SkillSummary["source"];
  }): Promise<SkillSummary> {
    const name = input.name.trim().slice(0, 60);
    const description = input.description.trim().slice(0, 200);
    const content = input.content.trim().slice(0, 20_000);
    if (!name) throw new Error("Skill name is required.");
    if (!content) throw new Error("Skill content is required.");
    const clash = this.#state.skills.find(
      (skill) => skill.name.toLowerCase() === name.toLowerCase() && skill.id !== input.id,
    );
    if (clash) throw new Error(`A skill named "${name}" already exists.`);
    const now = new Date().toISOString();
    if (input.id) {
      const skill = this.#state.skills.find((candidate) => candidate.id === input.id);
      if (!skill) throw new Error(`Unknown skill: ${input.id}`);
      Object.assign(skill, { name, description, content, updatedAt: now });
      await this.#persist();
      return { ...skill };
    }
    if (this.#state.skills.length >= MAX_SKILLS) throw new Error("Too many skills.");
    const skill: SkillSummary = {
      id: `skill-${randomUUID()}`,
      name,
      description,
      content,
      source: input.source,
      updatedAt: now,
    };
    this.#state.skills.push(skill);
    await this.#persist();
    return { ...skill };
  }

  async delete(id: string): Promise<void> {
    const before = this.#state.skills.length;
    this.#state.skills = this.#state.skills.filter((skill) => skill.id !== id);
    if (this.#state.skills.length === before) throw new Error(`Unknown skill: ${id}`);
    await this.#persist();
  }

  #persist(): Promise<void> {
    const text = `${JSON.stringify(this.#state, null, 2)}\n`;
    const path = this.#path;
    this.#writes = this.#writes.then(async () => {
      await mkdir(dirname(path), { recursive: true });
      const temporary = `${path}.${process.pid}.${randomUUID()}.tmp`;
      await writeFile(temporary, text, { encoding: "utf8", mode: 0o600 });
      await rename(temporary, path);
    });
    return this.#writes;
  }
}

function isSkill(value: unknown): value is SkillSummary {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.name === "string" &&
    typeof value.description === "string" &&
    typeof value.content === "string" &&
    (value.source === "user" || value.source === "mcp" || value.source === "agent") &&
    typeof value.updatedAt === "string"
  );
}
