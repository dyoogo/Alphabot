# Alpha Task Graph

Status: **VERIFIED_OFFLINE** (2026-11-28). Not packaged or installed yet. No real model turn has used it.

## Model

Project tasks (`src/backend/project-work.ts`) have an optional `dependsOn: string[]` (max 12 entries). Each entry is the ID of another task in the same project.

- **Acyclic by construction:** dependencies must already exist when a task is created and cannot be edited afterwards, so a cycle cannot be formed. Unknown, foreign-project and cancelled dependencies are rejected at creation, and duplicates are removed.
- **Gate:** `delegate` refuses while any dependency is not `accepted`. The error names each one with its status, e.g. `Waiting for dependencies to be accepted: task-a (queued)`. A dependency that was later cancelled or removed blocks the task with an instruction to cancel it or plan again.
- **Parallelism:** tasks with no pending dependencies can be delegated at the same time; nothing serializes independent branches.
- **Compatibility:** task files written before this change load with `dependsOn: []`.
- `pendingDependencies(task, tasks)` lives in `src/shared/task-graph.ts` and is shared by the backend and the interface.

## Interfaces

- **Agents:** Codex and Claude `project_work` tools accept `dependsOn` on `create`, and task summaries include `dependsOn`. OpenCode/ACP has no app tools.
- **Interface:** Project Work → *Depends on (must be accepted first)* multi-select on task creation; each task card shows *Waiting for: …* and disables *Delegate* while dependencies are pending.

## Evidence

- `project-work.test.ts`: 5 new tests (ordering with a rejected review in the middle, parallel roots, invalid dependencies, later cancellation, legacy file, command bounds).
- `ProjectWork.test.tsx`: waiting state, disabled delegation, `dependsOn` sent on create.

## Not done

- No automatic dispatch of newly unblocked tasks. The chief or the user still delegates; this is deliberate, to avoid model turns without authorization.
- No graph visualization.
- No per-task budget beyond the existing attempt budget.
