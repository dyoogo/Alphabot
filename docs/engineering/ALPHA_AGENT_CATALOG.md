# Alpha agent catalog

Status: **VERIFIED_OFFLINE** (2026-11-28). Not packaged or installed yet.

`src/shared/agent-templates.ts` holds **93 editable templates** (plus *Custom*), counted from the code: Leadership 5, Software Engineering 23, Game Development 12, Web Development 9, AI/Data/Automation 13, Systems & Graphics 11, DevOps & Infrastructure 11, Security & QA 9.

A template only pre-fills the creation form: name, role and standing instructions. It **grants no tools, permissions or integrations** and starts no process; the dialog says so. Real capabilities come from the project's tools, skills, routines and security policy.

Each catalog entry is compact data: focus, how the work is verified, and department. Its instructions are built from:

1. the specialist's focus and verification method;
2. a department rule, e.g. Games: "do not claim a mechanic works in-game when only compilation was validated"; Systems: "do not invent offsets or memory layouts";
3. a common rule: authorized project and tools only, record commands/exit codes/evidence, distinguish fact, hypothesis and not-run, no invented results.

The 10 original templates keep their IDs, labels and text.

## Interface

Create agent → Suggestions: department filter, search (label, role and instructions), and a scrollable list. Choosing a template fills the editable form and the department's avatar look.

## Evidence

`CreateAgentDialog.test.tsx`: unique IDs, at least 4 templates per department, field-length limits, rules present, and filter/search/fill behaviour in the dialog.

## Not done

- No natural-language agent generator (Agent Studio §16).
- No team builder (§17).
- No sanitized import/export of agent configurations.
- Templates do not declare per-template skills or tools.
