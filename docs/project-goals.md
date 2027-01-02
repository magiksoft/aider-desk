# AiderDesk project goals

These are the experiences we want to protect as AiderDesk changes. The [vision](../VISION.md) explains why they matter. The [design principles](design-principles.md) guide how we build them.

Use the relevant goals when planning or reviewing a change. The checks are ways to spot a problem, not claims that everything already works. When a task reveals a lasting expectation, refine the closest goal. Most tasks won't need an entry.

## G-1: Reliability — stay in control of delegated work

Developers can stop work, recover from interruptions and trust the permissions they chose.

- A denied tool does not run. Approval for one tool in one run does not grant permission to other tools or later runs.
- Stopping an agent preserves completed work and the conversation so far. The stopped run starts no further tool calls.
- After a crash, saved messages are still available. Opening a second instance does not resume a task still running in the first.

**Check:** Try a denied action and a one-run grant, then repeat in a new run. Stop an agent between two actions and inspect the history and resulting files. See the [approval](../src/main/agent/tools/__tests__/approval-manager.test.ts), [interruption](../src/main/agent/__tests__/agent-abort-controller.test.ts) and [recovery](../src/main/task/__tests__/task.durability.test.ts) cases.

## G-2: Onboarding — get to a first useful result

A new developer can choose how to work, connect a model and judge a small change without first learning the advanced settings.

- Someone who skips provider setup can find where to finish it later. Going back a step does not discard choices they already made.
- Before delegating, the developer can tell which actions will need their approval.
- With a working provider, they can open a project, delegate an edit and identify exactly what changed.

**Check:** Give a new user a repository with an `index.html` and ask them to change only the page title through the agent. Can they find and explain the changed line without coaching? The [wizard checks](../src/renderer/src/pages/__tests__/Onboarding.test.tsx) cover setup, not that first result.

## G-3: Extensibility — turn a repeated step into a reusable action

A developer can describe a routine job to the agent, review the customization and use it in the next task without modifying AiderDesk itself.

- A project command is available in that project, not in unrelated projects. It acts on the invoking task's checkout, including a separate worktree.
- A deterministic action such as reading a page title needs no model call once created.
- A broken optional extension does not prevent a developer from opening the workspace and working without it.

**Check:** The [project command example](../src/main/extensions/__tests__/create-extension-command.integration.test.ts) runs `/show-title` against two different checkouts and checks scope and model use. Separately, try opening a project with an extension that fails to load.

## G-4: Responsiveness — keep working while agents run

Background work should not get in the way of the task in front of the developer.

- While other tasks stream replies, the developer can type and edit a prompt without losing or reordering input.
- When switching tasks, the visible conversation and prompt belong to the selected task. Input never goes to the previous task.

**Check:** Alternate between two loaded conversations while another task streams. Type a different draft in each. Check the drafts and measure from selection to the correct conversation and usable prompt. Compare the slowest switches as well as typical ones. We don't yet have a repeatable timing benchmark.

## G-5: Scalability and resource efficiency — work through a full day

Developers can revisit projects and long conversations without having to restart AiderDesk to restore performance.

- Repeatedly visiting the same tasks should not keep increasing memory use once their contents have loaded.
- When background work finishes, idle tasks should not keep the CPU busy. Freeing resources must not discard saved history or unsent drafts.

**Check:** Repeat a fixed cycle of opening, switching and closing the same tasks. Compare memory and idle CPU after equal settling periods, then reopen the tasks and check their contents. For large repositories, the [repository-map benchmark](../packages/tree-sitter-utils/BENCHMARK.md) separates initial indexing from repeat requests. It does not measure whole-app resource use.

## G-6: Developer productivity — pick up where you left off

A developer supervising several tasks can see which ones need attention and review the results without reconstructing the conversation.

- Running tasks, requests for a decision and work ready for review are distinguishable without opening every task.
- Returning to an older message keeps the reader's place, even if the agent replied while the task was hidden. Someone following the latest message returns to the new end instead.
- From the task, the developer can inspect the diff and give feedback on a specific line before deciding what to keep.

**Check:** Leave one task waiting for approval, another streaming and a third ready for review. Identify each, return to a paused conversation and review a change. The [scroll diagnostic](../e2e/diagnostics/README.md) measured **0 px** of reading-position drift and **0 px** of final bottom gap on Linux with Playwright Chromium at `281874207` (2026-12-31). It checks scroll behavior, not switch speed.
