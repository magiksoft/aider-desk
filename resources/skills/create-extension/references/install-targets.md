# Installation targets

Use the user's explicit scope. If it is missing, ask “Just this project, or all your projects?” and wait. If several projects are possible, confirm which one. Choosing a scope isn't consent to install or execute code.

## Current project

`<project root>/.aider-desk/extensions/` belongs to the project opened in AiderDesk. The same extension is available to its tasks, including tasks running in different worktrees. It is not automatically shared via Git: `.aider-desk/` may be ignored.

Install relative to the **project root**, not the active task's worktree. At **execution**, resolve task files relative to `context.getTaskContext()?.getTaskDir()` after checking for an active task. Never infer the project by searching upward. If the root is unknown or outside the allowed write area, stop and clarify or provide manual instructions.

## Global

`~/.aider-desk/extensions/` applies to all the user's projects. Use only if explicitly chosen and permitted. Don't fall back to global if the project path is inaccessible. Never hard-code one project's path into a global action.

For both targets, follow the [project/global flow](project-global-flow.md). No registry update is needed.

## In-Repo

Only for explicit contributions in the AiderDesk source repository. Use `packages/extensions/extensions/` and the [In-Repo flow](in-repo-flow.md), including registry, metadata and type checks. This is not the normal way to customize a project, even in an AiderDesk checkout.
