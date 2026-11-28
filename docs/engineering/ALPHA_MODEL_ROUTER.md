# Alpha Model Router — task categories

Status: **VERIFIED_OFFLINE** (2026-11-28). Not packaged or installed. No real model turn has used it.

## Routing (existing, kept)

`routeWork` in `src/backend/project-work.ts` picks the model from the **user's explicit model order** in the project policy. The task's complexity and attempt number decide the position in that order and the desired effort (low → medium → high), and the effort is used only if the model's catalog lists it. No price, quality or benchmark is inferred.

## Categories (new)

`src/shared/model-router.ts` defines optional task categories:

| Category | Complexity | Model | Effort floor | Guidance sent with the task |
| --- | --- | --- | --- | --- |
| deterministic | low | **never** | — | Run an approved local routine |
| trivial | low | yes | — | Short change and output |
| standard | medium | yes | — | Run the relevant checks |
| complex | high | yes | — | Plan, change incrementally, verify |
| research | high | yes | — | Read-only; sources; facts vs hypotheses |
| critical | high | yes | high | Exact commands/exit codes; reviewer checks every criterion |
| review | medium | yes | — | Read-only independent review with file/line evidence |

- With a category, the store sets complexity from the category, so routing cannot contradict it.
- `deterministic` tasks are refused at delegation before any model routing or message.
- `critical` asks for at least high effort; a model without that effort keeps its catalog default (tested).
- The category and its guidance are included in the delegated task message.
- **"Read-only" is an instruction to the agent, not an OS or sandbox restriction.**
- Older task files load without a category.
- Codex and Claude `project_work` tools accept `category` on create.
- The UI has a *Category* select; it disables the complexity select, shows the guidance and labels task cards. *Delegate* is disabled for deterministic tasks.

## Evidence

- `project-work.test.ts`: effort floor including an unsupported floor, derived complexity, deterministic refusal with no preparation call, invalid category rejected.
- `ProjectWork.test.tsx`: category sent, guidance shown, complexity locked, deterministic delegation disabled.
- The guidance in the delegated message is not asserted by a service-level test yet.

## Not done

- No automatic classification of a task's category: the chief or the user chooses it.
- No escalation by measured performance history, since none is recorded yet.
- No budget per category.
- No local-model routing for Private mode (Ollama/LM Studio adapters are NOT_STARTED).
