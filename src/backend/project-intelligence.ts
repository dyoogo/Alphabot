/**
 * Alpha Project Intelligence: deterministic, local detection of a project's technical profile.
 *
 * - Bounded walk (entry, depth, file-size and time limits); symbolic links and junctions are never
 *   followed and dependency/build output folders are skipped.
 * - Only well-known manifest files are read, and only up to MAX_MANIFEST_BYTES each.
 * - Sensitive files (.env, keys, keystores...) are listed by relative path only, never read.
 * - Nothing is sent to a model. Commands are suggestions extracted from manifests: they are not
 *   authorized or executed by this module.
 */
import type { Dirent } from "node:fs";
import { lstat, open, readdir } from "node:fs/promises";
import { basename, extname, join, relative, sep } from "node:path";
import type {
  ProjectCommandSuggestion,
  ProjectProfile,
  ProjectStackItem,
} from "../shared/project-intelligence";

export const PROJECT_SCAN_LIMITS = {
  maxEntries: 20_000,
  maxDepth: 8,
  maxManifestBytes: 256 * 1024,
  maxDurationMs: 5_000,
};

const SKIPPED_DIRECTORIES = new Set([
  ".git",
  ".hg",
  ".svn",
  "node_modules",
  "bower_components",
  ".venv",
  "venv",
  "__pycache__",
  ".mypy_cache",
  ".pytest_cache",
  ".tox",
  "target",
  "dist",
  "build",
  "out",
  "bin",
  "obj",
  ".gradle",
  ".idea",
  ".vs",
  ".next",
  ".nuxt",
  ".svelte-kit",
  "coverage",
  // Unity
  "Library",
  "Temp",
  "Logs",
  "UserSettings",
  // Unreal
  "Binaries",
  "Intermediate",
  "DerivedDataCache",
  "Saved",
]);

/** Hidden folders that describe the project itself; every other hidden folder is skipped. */
const VISIBLE_HIDDEN_DIRECTORIES = new Set([
  ".github",
  ".gitlab",
  ".circleci",
  ".devcontainer",
  ".vscode",
]);
/** Manifests deeper than this (folders below the root) are treated as vendored or nested noise. */
const MAX_MANIFEST_DEPTH = 3;
const MAX_STACK_ITEMS = 80;

function isSkippedDirectory(name: string) {
  return (
    SKIPPED_DIRECTORIES.has(name) || (name.startsWith(".") && !VISIBLE_HIDDEN_DIRECTORIES.has(name))
  );
}

const LANGUAGE_BY_EXTENSION: Record<string, string> = {
  ".c": "C",
  ".h": "C/C++ header",
  ".cc": "C++",
  ".cpp": "C++",
  ".cxx": "C++",
  ".hpp": "C++",
  ".cs": "C#",
  ".rs": "Rust",
  ".go": "Go",
  ".java": "Java",
  ".kt": "Kotlin",
  ".kts": "Kotlin",
  ".swift": "Swift",
  ".py": "Python",
  ".js": "JavaScript",
  ".mjs": "JavaScript",
  ".cjs": "JavaScript",
  ".jsx": "JavaScript",
  ".ts": "TypeScript",
  ".tsx": "TypeScript",
  ".php": "PHP",
  ".sql": "SQL",
  ".dart": "Dart",
  ".vue": "Vue",
  ".svelte": "Svelte",
  ".hlsl": "HLSL",
  ".glsl": "GLSL",
  ".shader": "ShaderLab",
  ".ps1": "PowerShell",
  ".sh": "Shell",
  ".lua": "Lua",
  ".gd": "GDScript",
};

const SENSITIVE_NAME =
  /^(?:\.env(?:\..+)?|.*\.(?:pem|key|p12|pfx|keystore|jks|ppk)|id_(?:rsa|ed25519|ecdsa|dsa)|credentials(?:\.json)?|secrets?\.(?:json|ya?ml|toml)|\.npmrc|\.pypirc|\.netrc|service-account.*\.json)$/i;

const MANIFEST_NAMES = new Set([
  "package.json",
  "pyproject.toml",
  "requirements.txt",
  "setup.py",
  "Pipfile",
  "Cargo.toml",
  "go.mod",
  "CMakeLists.txt",
  "pom.xml",
  "build.gradle",
  "build.gradle.kts",
  "settings.gradle",
  "settings.gradle.kts",
  "pubspec.yaml",
  "composer.json",
  "Dockerfile",
  "docker-compose.yml",
  "docker-compose.yaml",
  "compose.yml",
  "compose.yaml",
  "ProjectVersion.txt",
  "manifest.json",
  "Makefile",
  "meson.build",
]);

interface WalkResult {
  files: string[];
  directories: string[];
  entries: number;
  truncated: string | null;
}

async function walk(root: string, limits = PROJECT_SCAN_LIMITS): Promise<WalkResult> {
  const files: string[] = [];
  const directories: string[] = [];
  let entries = 0;
  let truncated: string | null = null;
  const deadline = Date.now() + limits.maxDurationMs;
  const queue: Array<{ path: string; depth: number }> = [{ path: root, depth: 0 }];
  while (queue.length && !truncated) {
    const current = queue.shift() as { path: string; depth: number };
    let children: Dirent[];
    try {
      children = await readdir(current.path, { withFileTypes: true });
    } catch {
      continue;
    }
    children.sort((a, b) => a.name.localeCompare(b.name));
    for (const child of children) {
      if (++entries > limits.maxEntries) {
        truncated = `Stopped after ${limits.maxEntries} entries.`;
        break;
      }
      if (Date.now() > deadline) {
        truncated = `Stopped after ${limits.maxDurationMs} ms.`;
        break;
      }
      // Dirent never follows links; symbolic links and junctions are skipped entirely.
      if (child.isSymbolicLink()) continue;
      const full = join(current.path, child.name);
      const rel = relative(root, full).split(sep).join("/");
      if (child.isDirectory()) {
        if (isSkippedDirectory(child.name)) {
          directories.push(rel);
          continue;
        }
        directories.push(rel);
        if (current.depth + 1 < limits.maxDepth)
          queue.push({ path: full, depth: current.depth + 1 });
      } else if (child.isFile()) {
        files.push(rel);
      }
    }
  }
  return { files, directories, entries: Math.min(entries, limits.maxEntries), truncated };
}

async function readSmall(root: string, rel: string, limit: number): Promise<string | null> {
  const full = join(root, ...rel.split("/"));
  try {
    const info = await lstat(full);
    if (!info.isFile()) return null;
    const handle = await open(full, "r");
    try {
      const size = Math.min(info.size, limit);
      const buffer = Buffer.alloc(size);
      await handle.read(buffer, 0, size, 0);
      return buffer.toString("utf8");
    } finally {
      await handle.close();
    }
  } catch {
    return null;
  }
}

function parseJson(text: string | null): Record<string, unknown> | null {
  if (!text) return null;
  try {
    const value = JSON.parse(text);
    return value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

const JS_FRAMEWORKS: Array<[string, string]> = [
  ["next", "Next.js"],
  ["react-native", "React Native"],
  ["react", "React"],
  ["vue", "Vue"],
  ["@angular/core", "Angular"],
  ["svelte", "Svelte"],
  ["solid-js", "SolidJS"],
  ["electron", "Electron"],
  ["@tauri-apps/api", "Tauri"],
  ["vite", "Vite"],
  ["express", "Express"],
  ["fastify", "Fastify"],
  ["@nestjs/core", "NestJS"],
  ["vitest", "Vitest"],
  ["jest", "Jest"],
  ["@playwright/test", "Playwright"],
  ["typescript", "TypeScript"],
];

const SCRIPT_KINDS: Array<[RegExp, ProjectCommandSuggestion["kind"]]> = [
  [/^test(?::|$)/, "test"],
  [/^(?:lint|check|typecheck)(?::|$)/, "lint"],
  [/^build(?::|$)/, "build"],
  [/^(?:dev|start|serve|preview)(?::|$)/, "run"],
];

function packageManager(files: Set<string>, dir: string): string {
  const at = (name: string) => files.has(dir ? `${dir}/${name}` : name);
  if (at("bun.lock") || at("bun.lockb")) return "bun";
  if (at("pnpm-lock.yaml")) return "pnpm";
  if (at("yarn.lock")) return "yarn";
  return "npm";
}

function dirOf(rel: string) {
  const index = rel.lastIndexOf("/");
  return index < 0 ? "" : rel.slice(0, index);
}

function isAncestor(parent: string, child: string) {
  return parent === "" ? child !== "" : child.startsWith(`${parent}/`);
}

function prefixed(dir: string, command: string) {
  return dir ? `(cd ${dir}) ${command}` : command;
}

/** Inspects `root` and returns its technical profile. Never throws for unreadable content. */
export async function inspectProject(
  root: string,
  limits = PROJECT_SCAN_LIMITS,
): Promise<ProjectProfile> {
  const info = await lstat(root);
  if (!info.isDirectory()) throw new Error("Project folder is not a directory.");
  const scan = await walk(root, limits);
  const fileSet = new Set(scan.files);
  const stacks: ProjectStackItem[] = [];
  const commands: ProjectCommandSuggestion[] = [];
  const warnings: string[] = [];
  const add = (item: ProjectStackItem) => {
    if (!stacks.some((s) => s.id === item.id && s.evidence === item.evidence)) stacks.push(item);
  };
  const suggest = (item: ProjectCommandSuggestion) => {
    if (!commands.some((c) => c.command === item.command)) commands.push(item);
  };
  const read = (rel: string) => readSmall(root, rel, limits.maxManifestBytes);

  // Languages by extension.
  const languageCounts = new Map<string, number>();
  for (const file of scan.files) {
    const language = LANGUAGE_BY_EXTENSION[extname(file).toLowerCase()];
    if (language) languageCounts.set(language, (languageCounts.get(language) ?? 0) + 1);
  }

  const manifests = scan.files.filter(
    (file) =>
      file.split("/").length - 1 <= MAX_MANIFEST_DEPTH &&
      (MANIFEST_NAMES.has(basename(file)) ||
        /\.(?:sln|csproj|fsproj|uproject|uplugin)$/i.test(file)),
  );

  for (const file of manifests) {
    const name = basename(file);
    const dir = dirOf(file);
    if (name === "package.json") {
      const json = parseJson(await read(file));
      if (!json) {
        warnings.push(`${file} could not be parsed.`);
        continue;
      }
      const pm = packageManager(fileSet, dir);
      add({
        id: "node",
        name: "Node.js package",
        evidence: file,
        detail: `package manager: ${pm}`,
      });
      const deps = { ...record(json.dependencies), ...record(json.devDependencies) };
      for (const [dep, label] of JS_FRAMEWORKS) {
        if (typeof deps[dep] === "string") {
          add({
            id: dep,
            name: label,
            evidence: file,
            version: String(deps[dep]),
          });
        }
      }
      for (const [script] of Object.entries(record(json.scripts))) {
        const kind = SCRIPT_KINDS.find(([pattern]) => pattern.test(script))?.[1];
        if (kind) {
          suggest({
            kind,
            command: prefixed(dir, `${pm} run ${script}`),
            source: file,
          });
        }
      }
    } else if (
      name === "pyproject.toml" ||
      name === "requirements.txt" ||
      name === "setup.py" ||
      name === "Pipfile"
    ) {
      const text = (await read(file)) ?? "";
      add({ id: "python", name: "Python", evidence: file });
      if (
        /\bpytest\b/i.test(text) ||
        scan.files.some((f) => /(^|\/)(?:test_[^/]+|[^/]+_test)\.py$/.test(f))
      ) {
        suggest({ kind: "test", command: prefixed(dir, "python -m pytest"), source: file });
      }
      for (const [pattern, label] of [
        [/\bdjango\b/i, "Django"],
        [/\bfastapi\b/i, "FastAPI"],
        [/\bflask\b/i, "Flask"],
        [/\btorch\b/i, "PyTorch"],
        [/\btensorflow\b/i, "TensorFlow"],
      ] as Array<[RegExp, string]>) {
        if (pattern.test(text)) add({ id: label.toLowerCase(), name: label, evidence: file });
      }
    } else if (name === "Cargo.toml") {
      add({ id: "rust", name: "Rust (Cargo)", evidence: file });
      suggest({ kind: "build", command: prefixed(dir, "cargo build"), source: file });
      suggest({ kind: "test", command: prefixed(dir, "cargo test"), source: file });
    } else if (name === "go.mod") {
      const goVersion = /^go\s+(\S+)/m.exec((await read(file)) ?? "")?.[1];
      add({
        id: "go",
        name: "Go modules",
        evidence: file,
        ...(goVersion ? { version: goVersion } : {}),
      });
      suggest({ kind: "build", command: prefixed(dir, "go build ./..."), source: file });
      suggest({ kind: "test", command: prefixed(dir, "go test ./..."), source: file });
    } else if (name === "CMakeLists.txt") {
      // Only the top-most CMakeLists.txt in each tree is a build entry point.
      if (
        manifests.some(
          (other) => basename(other) === "CMakeLists.txt" && isAncestor(dirOf(other), dir),
        )
      )
        continue;
      const text = (await read(file)) ?? "";
      const minimum = /cmake_minimum_required\s*\(\s*VERSION\s+([\d.]+)/i.exec(text)?.[1];
      add({
        id: "cmake",
        name: "CMake",
        evidence: file,
        ...(minimum ? { version: `>= ${minimum}` } : {}),
      });
      if (/\bfind_package\s*\(\s*Vulkan\b/i.test(text))
        add({ id: "vulkan", name: "Vulkan", evidence: file });
      suggest({
        kind: "build",
        command: prefixed(dir, "cmake -S . -B build && cmake --build build"),
        source: file,
      });
      if (/\benable_testing\s*\(|\badd_test\s*\(/i.test(text)) {
        suggest({ kind: "test", command: prefixed(dir, "ctest --test-dir build"), source: file });
      }
    } else if (/\.sln$/i.test(name)) {
      add({ id: "dotnet-solution", name: ".NET solution", evidence: file });
      suggest({ kind: "build", command: `dotnet build "${file}"`, source: file });
    } else if (/\.(?:cs|fs)proj$/i.test(name)) {
      const text = (await read(file)) ?? "";
      const framework = /<TargetFrameworks?>([^<]+)</i.exec(text)?.[1];
      add({
        id: "dotnet",
        name: ".NET project",
        evidence: file,
        ...(framework ? { version: framework } : {}),
      });
      if (/Microsoft\.NET\.Test\.Sdk|xunit|nunit|MSTest/i.test(text)) {
        suggest({ kind: "test", command: `dotnet test "${file}"`, source: file });
      }
    } else if (name === "ProjectVersion.txt" && /(^|\/)ProjectSettings$/.test(dir)) {
      const text = (await read(file)) ?? "";
      const version = /m_EditorVersion:\s*(\S+)/.exec(text)?.[1];
      add({ id: "unity", name: "Unity", evidence: file, ...(version ? { version } : {}) });
      const unityRoot = dirOf(dir);
      const packages = parseJson(
        await read(unityRoot ? `${unityRoot}/Packages/manifest.json` : "Packages/manifest.json"),
      );
      const deps = Object.keys(record(packages?.dependencies));
      if (deps.length) {
        add({
          id: "unity-packages",
          name: "Unity packages",
          evidence: unityRoot ? `${unityRoot}/Packages/manifest.json` : "Packages/manifest.json",
          detail: `${deps.length} packages${deps.includes("com.unity.test-framework") ? ", Test Framework" : ""}${deps.includes("com.unity.inputsystem") ? ", Input System" : ""}${deps.includes("com.unity.addressables") ? ", Addressables" : ""}`,
        });
      }
      if (scan.files.some((f) => /(^|\/)Assets\/.*\.asmdef$/i.test(f) && /tests?/i.test(f))) {
        add({ id: "unity-tests", name: "Unity test assemblies", evidence: "Assets/**/*.asmdef" });
      }
      warnings.push(
        "Unity: run the Editor in batch mode for builds/tests and never alongside an open Editor on the same project.",
      );
    } else if (/\.uproject$/i.test(name)) {
      const json = parseJson(await read(file));
      const engine =
        typeof json?.EngineAssociation === "string" ? json.EngineAssociation : undefined;
      const modules = Array.isArray(json?.Modules) ? json.Modules.length : 0;
      const plugins = Array.isArray(json?.Plugins) ? json.Plugins.length : 0;
      add({
        id: "unreal",
        name: "Unreal Engine",
        evidence: file,
        ...(engine ? { version: engine } : {}),
        detail: `${modules} C++ modules, ${plugins} plugins listed`,
      });
    } else if (name === "build.gradle" || name === "build.gradle.kts") {
      const text = (await read(file)) ?? "";
      const android = /com\.android\.(?:application|library)/.test(text);
      add({
        id: android ? "android" : "gradle",
        name: android ? "Android (Gradle)" : "Gradle",
        evidence: file,
      });
      const wrapper =
        fileSet.has(dir ? `${dir}/gradlew.bat` : "gradlew.bat") ||
        fileSet.has(dir ? `${dir}/gradlew` : "gradlew");
      const gradle = wrapper ? "gradlew" : "gradle";
      suggest({ kind: "build", command: prefixed(dir, `${gradle} build`), source: file });
      suggest({ kind: "test", command: prefixed(dir, `${gradle} test`), source: file });
    } else if (name === "pom.xml") {
      add({ id: "maven", name: "Maven", evidence: file });
      suggest({ kind: "test", command: prefixed(dir, "mvn test"), source: file });
    } else if (name === "pubspec.yaml") {
      const flutter = /^\s*flutter\s*:/m.test((await read(file)) ?? "");
      add({ id: flutter ? "flutter" : "dart", name: flutter ? "Flutter" : "Dart", evidence: file });
      suggest({
        kind: "test",
        command: prefixed(dir, flutter ? "flutter test" : "dart test"),
        source: file,
      });
    } else if (name === "composer.json") {
      add({ id: "php", name: "PHP (Composer)", evidence: file });
    } else if (name === "Dockerfile") {
      add({ id: "docker", name: "Docker", evidence: file });
    } else if (/^(?:docker-)?compose\.ya?ml$/.test(name)) {
      add({ id: "docker-compose", name: "Docker Compose", evidence: file });
    } else if (name === "Makefile") {
      add({ id: "make", name: "Make", evidence: file });
    } else if (name === "meson.build") {
      add({ id: "meson", name: "Meson", evidence: file });
    }
  }

  const git = scan.directories.includes(".git") || fileSet.has(".git");
  const ci = scan.files.filter(
    (f) =>
      /^\.github\/workflows\/[^/]+\.ya?ml$/.test(f) ||
      f === ".gitlab-ci.yml" ||
      f === "azure-pipelines.yml",
  );
  const docs = scan.files
    .filter(
      (f) =>
        /^(?:README|CONTRIBUTING|ARCHITECTURE|AGENTS|CLAUDE|CHANGELOG|SECURITY)(?:\.[a-z]+)?$/i.test(
          f,
        ) || /^docs\/[^/]+\.md$/i.test(f),
    )
    .slice(0, 40);
  const sensitive = scan.files.filter((f) => SENSITIVE_NAME.test(basename(f))).slice(0, 100);
  if (sensitive.length)
    warnings.push("Sensitive files are present. Keep them out of agent context and exports.");
  if (scan.truncated) warnings.push(`Scan incomplete: ${scan.truncated}`);
  if (stacks.length > MAX_STACK_ITEMS) {
    warnings.push(`Showing the first ${MAX_STACK_ITEMS} of ${stacks.length} detected items.`);
    stacks.length = MAX_STACK_ITEMS;
  }

  return {
    root,
    scannedAt: new Date().toISOString(),
    entriesScanned: scan.entries,
    truncated: scan.truncated !== null,
    languages: [...languageCounts]
      .map(([name, files]) => ({ name, files }))
      .sort((a, b) => b.files - a.files || a.name.localeCompare(b.name)),
    stacks,
    commands,
    git,
    ci,
    docs,
    sensitive,
    skippedDirectories: [
      ...new Set(scan.directories.filter((d) => isSkippedDirectory(basename(d)))),
    ].slice(0, 50),
    warnings,
  };
}
