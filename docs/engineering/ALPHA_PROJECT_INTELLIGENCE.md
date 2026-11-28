# Alpha Project Intelligence

Status: **VERIFIED_OFFLINE** (2026-11-28). Not packaged or installed yet.

## What it does

`src/backend/project-intelligence.ts` → `inspectProject(folder)` builds a technical profile of a project folder. It is deterministic: no model is called and nothing leaves the computer.

- **Detected from manifests:** Node.js package manager (bun/pnpm/yarn/npm) and frameworks (React, Vue, Angular, Next.js, Svelte, SolidJS, Electron, Tauri, Vite, Express, NestJS, Vitest, Jest, Playwright, TypeScript); Python (Django, FastAPI, Flask, PyTorch, TensorFlow, pytest); Rust/Cargo; Go modules; CMake (minimum version, Vulkan, CTest); .NET solutions/projects (target framework, test SDKs); Unity (`ProjectSettings/ProjectVersion.txt` editor version, `Packages/manifest.json`, test assemblies); Unreal (`.uproject` engine association, module and plugin counts); Gradle/Android; Maven; Flutter/Dart; PHP/Composer; Docker and Compose; Make; Meson.
- **Also reported:** languages by file extension, Git, CI workflows, top-level docs, suggested build/test/lint/run commands with the file they came from, and sensitive files by relative path only.

Every detected item carries `evidence`, the relative path of the file it was extracted from. Commands are suggestions: detection never authorizes or runs them.

## Limits and safety

- Bounded walk: 20 000 entries, depth 8, 5 s, 256 KiB per manifest. The result says when a scan was incomplete.
- Symbolic links and junctions are never followed.
- Skipped: dependency/build output (`node_modules`, `target`, `bin`, `obj`, Unity `Library`/`Temp`, Unreal `Intermediate`/`Binaries`/`Saved`...) and hidden folders other than `.github`, `.gitlab`, `.circleci`, `.devcontainer`, `.vscode`.
- Manifests deeper than 3 folders are ignored as vendored or nested noise; at most 80 stack items are returned.
- Sensitive files (`.env*`, keys, keystores, credentials) are listed by name and never read.

## Where it is used

Project Activity → **Project profile** → *Analyze project* (IPC `project:inspect`, one scan per project at a time).

## Evidence

- `project-intelligence.test.ts`: 8 tests on synthetic projects (web app, Unity, Unreal/CMake/.NET/Rust/Go/Python/Android, sensitive files, junction not followed, entry limit, hidden caches, non-directory).
- `ProjectProfile.test.tsx`: 2 UI tests.
- Real run on this repository: 596 entries in 51 ms, with the correct stack (SolidJS 1.9.14, Electron 43.4.0, Vite, Vitest, TypeScript, bun). The first real run exposed noise from `.alpha-tools`/`.alpha-lab` caches and lab worktrees (20 000-entry truncation); this was fixed with the hidden-folder and depth rules and covered by a test.

## Not done

- Not exposed to agents as a tool yet.
- No incremental reindexing or persistent per-project profile yet.
- Not run on real Alpha Studio game projects: these need your explicit authorization per project.
- No code map (classes, imports, references). That is the separate Project Map module, still NOT_STARTED.
