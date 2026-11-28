# Alpha roadmap

**Product objective (2026-11-26):** a professional Alpha Studio platform, trustworthy for any project and client data, with any provider and MCP access. Acceptance criteria and stages are in [docs/PROFESSIONAL_OBJECTIVE.md](docs/PROFESSIONAL_OBJECTIVE.md).

| Phase | Scope | Status |
| --- | --- | --- |
| 0 | Authorized tag, license, architecture, inventory, original runtime | AUDITED_WITH_FINDINGS |
| 1 | Alpha identity, existing UI, external dependency removal, build | IN_PROGRESS |
| 2 | Codex/Claude real simultaneous sessions, queues, events | PARTIAL: profiles/catalogs verified; inference collaboration pending |
| 3 | Projects, workspaces, worktrees, permissions, persistence | NOT_RUN |
| 4 | Privacy Guard, OS isolation, egress policy, security tests | NOT_RUN |
| 5 | Director, missions, dependencies, review | NOT_RUN |
| 6 | Live Network, real messages, timeline, Kanban | NOT_RUN |
| 7 | Development adapters and MCP | NOT_RUN |
| 8 | Local providers, memory, offline operation | NOT_RUN |
| 9 | Full validation and Windows installer | NOT_RUN |

Original runtime verification precedes Phase 1. Existing unsafe provider settings block real agent runs until permission enforcement is implemented. The complete 20-step collaboration acceptance test requires explicitly authorized credential use and real Codex/Claude availability. No existing upstream feature is automatically counted as validated.
