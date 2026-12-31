# Design principles

Use these rules to choose between plausible implementations. Start with [the product vision](../VISION.md) for feature placement and consult the relevant [architecture decision records](adr/README.md) for details. This guide does not supersede either.

**Status:** Confirmed rules have explicit project guidance. Drafts are inferences for review, not requirements. If two rules conflict and the sources do not settle the choice, ask the maintainer before making an exception.

When revising this guide, check maintainer corrections against the history of `main`, current code and tests. PRs cover only part of that history. Cite public evidence here and distinguish a one-off decision from a general rule.

## DP-1: Keep optional workflows out of core

- **Status:** confirmed
- **Scope:** New capabilities and existing features being reconsidered or refactored.
- **Rule:** Reuse or fix what exists first. Try configuration, a skill, a command or a profile before building an extension. If an extension lacks a capability, first consider extending an existing lifecycle hook. Keep workflow policy, its tests and fixtures with the extension.
- **Reject:** Keeping an optional integration in core just because it shipped there, or adding a fallback-specific agent loop when a general step hook can expose the same decision.
- **Why:** The base workspace should remain useful without the integration, its dependencies or its configuration.
- **Evidence:** [VISION.md](../VISION.md#where-a-feature-belongs) and the [Claude Agent SDK extraction](https://github.com/magiksoft/aider-desk/commit/1f66c6e8c). The host [extended `onAgentStepFinished`](https://github.com/magiksoft/aider-desk/commit/8b7025f2c); [Model Fallback](../packages/extensions/extensions/model-fallback/index.ts) decides when to switch models. [Run Review](../packages/extensions/extensions/run-review/index.ts) owns severity filtering.
- **Enforcement:** Explain why an extension or a small reusable [API addition](adr/extensions/0029-lifecycle-hook-extension-system.md) cannot solve a proposed core change. Check that removing the extension leaves core and its tests independent of it. Use [synthetic fixtures](adr/extensions/0042-extension-isolation.md) for host contract tests.
- **Exceptions:** Task lifecycle, agent execution and enforcement of approval decisions (DP-3) belong to the host. An extension can influence these through the public contract.

## DP-2: Define renderer operations once for both clients

- **Status:** confirmed
- **Scope:** Renderer requests to main-process services in Electron and the browser.
- **Rule:** Define the operation on `ApplicationAPI`. Implement it in preload and `BrowserApi`. Validate REST inputs on the server. Have both transports call the same domain operation: for example, `EventsHandler` resolves the task and delegates `commitChanges` to it. Keep mutations off the read-only API.
- **Reject:** Calling IPC directly from a component, reimplementing business logic in a route, or relying on a hidden button to prevent writes.
- **Why:** A shared contract keeps desktop and browser behavior aligned. Only the server can enforce remote access restrictions.
- **Evidence:** [ADR-0002](adr/core-architecture/0002-preload-ipc-bridge-and-api-contract.md) and [ADR-0020](adr/api-surface/0020-remote-access-tunnel-and-readonly-mode.md). Trace `removeQueuedPrompt` from the [contract](../packages/common/src/api.ts) through [preload](../src/preload/index.ts) or [BrowserApi](../src/renderer/src/api/browser-api.ts) and its [validated route](../src/main/server/rest-api/project-api.ts). The [Git refactor](https://github.com/magiksoft/aider-desk/commit/0b9654609) moved task operations out of [EventsHandler](../src/main/events-handler.ts).
- **Enforcement:** Run `npm run typecheck`, compare both paths, and check new routes against [read-only API tests](../src/main/server/rest-api/__tests__/readonly-api.test.ts).
- **Exceptions:** Host-initiated notifications use the [event bus](adr/core-architecture/0003-socket-io-event-bus.md), not request methods.

## DP-3: Enforce tool consent in the host

- **Status:** confirmed
- **Scope:** Approval of built-in, MCP and provider-executed tools.
- **Rule:** Route approval requests through `ApprovalManager`. Honor extension vetoes before auto-approval, use the task's current autonomy mode and keep run-only grants scoped to the requested key and run.
- **Reject:** Letting a provider approve its own request because the task is autonomous, or saving a run-only grant to the profile.
- **Why:** Switching providers or delegating a task must not silently expand permission.
- **Evidence:** [ADR-0009](adr/agent-system/0009-tool-approval-and-autonomy-modes.md) and the `onToolApproval` and `onHandleApproval` gates in [ApprovalManager](../src/main/agent/tools/approval-manager.ts).
- **Enforcement:** Exercise vetoes, mode changes and grant isolation in the [approval tests](../src/main/agent/tools/__tests__/approval-manager.test.ts).
- **Exceptions:** None. An automatic decision still goes through the policy checks.

## DP-4: Separate shared renderer state from dependency injection

- **Status:** confirmed
- **Scope:** Choosing how to expose state in React. For what to share between tasks, see DP-10.
- **Rule:** Keep state local if only one component needs it. Put changing shared state in a Zustand store. Subscribe to the smallest useful slice. Use React Context to inject stable services such as the API client.
- **Reject:** A new context provider carrying all tasks and messages so a component can read one task's token count.
- **Why:** Unrelated updates should not force every consumer to render. Event handlers also need access outside React.
- **Evidence:** [ADR-0021](adr/frontend-ui/0021-zustand-for-state-context-for-di.md), [`useTaskTokensInfo`](../src/renderer/src/stores/taskStore.ts) and [`ApiProvider`](../src/renderer/src/contexts/ApiContext.tsx).
- **Enforcement:** Review the selector and which updates trigger it. Check that consumers do not subscribe to the entire store.
- **Exceptions:** Existing mutable contexts are not a precedent for new shared state or a reason to rewrite unrelated components.

## DP-5: Change persisted data through its owner

- **Status:** confirmed
- **Scope:** Storage choices and schema changes for user work, settings, execution state and extension data.
- **Rule:** Use `Store` for global settings, `Task` and `ContextManager` for task files, and `DurabilityManager` for execution journals. Resolve new extension-owned configuration, uploads, state and caches relative to the installed extension folder. When defaults cannot safely read older data, add the next versioned migration in the owning subsystem.
- **Reject:** Writing task JSON directly from an API handler, storing work in browser storage, or treating `DataManager` as a universal persistence service.
- **Why:** Each owner controls its format, recovery and lifetime. Copying a task directory, for example, does not transfer a running execution.
- **Evidence:** [Domain ownership](adr/data-and-state/0026-central-data-manager.md), [migration chains](adr/data-and-state/0027-versioned-migration-chains.md), [execution journals](adr/data-and-state/0042-durable-agent-execution-journals.md) and [`ContextManager.migrateContext`](../src/main/task/context-manager.ts). The [extension storage addendum](adr/extensions/0042-extension-isolation.md#addendum-extension-owned-data-storage-2026-10-14) governs [Sound Notification uploads](../packages/extensions/extensions/sound-notification/audio.ts).
- **Enforcement:** Check missing, old and current inputs. For task writes, verify [save and recovery behavior](../src/main/task/__tests__/context-manager.save-recovery.test.ts).
- **Exceptions:** Use [renderer-local storage](adr/data-and-state/0028-renderer-local-persistence.md) for disposable UI preferences. Extensions may reference user-selected external files. The existing [`extension_state` table](../src/main/data-manager/data-manager.ts) is not a precedent for new extension files; migrate existing stores separately.

## DP-6: Keep model input separate from conversation history

- **Status:** confirmed
- **Scope:** Agent request preparation and summary-based agent compaction.
- **Rule:** Transform copies for outgoing requests and preserve tool-call/result pairs. For persistent summary compaction, take a checkpoint first and replace history only after verifying a nonempty assistant summary and checking cancellation.
- **Reject:** Saving optimized request messages back to the task, or treating the last returned message as a successful summary regardless of its role.
- **Why:** A failed or cancelled model call must not erase the developer's conversation.
- **Evidence:** [ADR-0010](adr/agent-system/0010-context-compaction-and-optimization.md), [`prepareMessagesForModel`](../src/main/agent/message-preparation/index.ts) and the agent branch of [`Task.compactConversation`](../src/main/task/task.ts) corrected in [PR #1052](https://github.com/magiksoft/aider-desk/pull/1052).
- **Enforcement:** Check the [prompt-only and cancelled partial-reply cases](../src/main/task/__tests__/task.context-models.test.ts) against the original context.
- **Exceptions:** Explicit history edits and non-summary smart compaction are separate task operations, not request optimizations.

## DP-7: Resolve provider differences in the adapter

- **Status:** confirmed
- **Scope:** Built-in and extension-provided model integrations.
- **Rule:** Decide placement with DP-1 first. Optional integrations can expose `getProviders()`; built-ins register strategies with `ModelManager`. Share settings resolution across discovery and execution. Map available limits, prices and modalities to shared metadata.
- **Reject:** Adding model-name checks in the agent loop, registering every provider in core, or returning only IDs when the provider supplies usable metadata.
- **Why:** Endpoint defaults can otherwise send requests to different services. Missing metadata can make paid usage appear free.
- **Evidence:** [ADR-0013](adr/model-integration/0013-provider-adapter-registry.md) describes built-ins. [`ModelManager.registerExtensionProviders`](../src/main/models/model-manager.ts) also accepts providers such as [Auggie SDK](../packages/extensions/extensions/auggie-sdk/index.ts), [moved out of core](https://github.com/magiksoft/aider-desk/commit/21f454653).
- **Enforcement:** Test discovery and both execution modes where supported. [OpenLLM](../src/main/models/providers/__tests__/openllm.test.ts) checks explicit profile URL, then environment, then local default. [Atlas Cloud](../src/main/models/providers/__tests__/atlascloud.test.ts) checks metadata conversion.
- **Exceptions:** Do not invent prices or limits that the provider does not supply.

## DP-8: Require a dependency to justify its maintenance cost

- **Status:** confirmed
- **Scope:** Choosing between an existing library, a local helper and an additional package.
- **Rule:** Name the responsibility the package would take over. Prefer a local helper if a wrapper only shortens setup and leaves the lifecycle with AiderDesk. Consider a library when it supplies substantial behavior the project would otherwise implement and maintain.
- **Reject:** Adding a wrapper just to shorten a component, or reimplementing a protocol solely to avoid a dependency.
- **Why:** A wrapper can add a compatibility constraint without eliminating cancellation, retry or cleanup work. A protocol SDK can remove the need to maintain a wire implementation.
- **Evidence:** [PR #989 review](https://github.com/magiksoft/aider-desk/pull/989#pullrequestreview-5769364687) favored a [local Ghostty helper](../src/renderer/src/components/terminal/terminal-emulator.ts). By contrast, the [ACP client](../packages/acp-client/src/client.ts) uses the protocol SDK for RPC and framing, while the [Antigravity extension](../packages/extensions/extensions/antigravity-acp/index.ts) owns CLI-specific behavior.
- **Enforcement:** Compare remaining code and failure handling, not just line counts. Retain behavioral coverage such as the [emulator lifecycle tests](../src/renderer/src/components/terminal/__tests__/terminal-emulator.test.ts). Apply DP-9 if the selected package falls within its scope.
- **Exceptions:** None. This is a tradeoff, not a ban on dependencies.

## DP-9: Pin direct dependencies in the app and extensions packages

- **Status:** confirmed
- **Scope:** [Root](../package.json), [app](../packages/app/package.json) and [extensions](../packages/extensions/package.json) manifests only.
- **Rule:** Use exact dependency versions. After a bump, run `npm install` at the root and include the updated lockfile. Check the extension workspace's own resolution when it differs from the hoisted version.
- **Reject:** Using a caret or tilde range and relying on the repository lockfile to constrain consumers.
- **Why:** npm omits `package-lock.json` from published tarballs. The app package generator copies dependency versions from the root manifest.
- **Evidence:** [ADR-0032](adr/packages-monorepo/0032-exact-version-pinning.md), the [original pinning change](https://github.com/magiksoft/aider-desk/commit/93b76eef2) and the [package generator](../packages/app/scripts/generate-package.mjs).
- **Enforcement:** Compare manifest pins, generated app dependencies and [lockfile](../package-lock.json) resolutions in review.
- **Exceptions:** Keep the existing root `overrides` ranges for `@tootallnate/once` and `jsondiffpatch` and the extensions package's `zod` peer range, as documented in [AGENTS.md](../AGENTS.md#dependency-management).

## DP-10: Share checkout state by directory, not by task

- **Status:** confirmed
- **Scope:** Git state, updated files and directory watchers for local and worktree tasks.
- **Rule:** Resolve the actual task directory. Share checkout data across views of that directory, and share watchers only when their options match. Release a subscription when its consumer leaves; clear shared state or close the watcher after the last consumer leaves.
- **Reject:** Fetching branch data separately for each task, sharing it across every worktree in a project, or clearing it when one idle task unloads.
- **Why:** Two tasks may edit the same checkout, while two worktrees in the same project can have different branches and uncommitted changes.
- **Evidence:** [Git state sharing](https://github.com/magiksoft/aider-desk/commit/fff55d62c) and the [idle-unload correction](https://github.com/magiksoft/aider-desk/commit/77fe2c278) explain the [Git store's subscriber lifetime](../src/renderer/src/stores/gitStateStore.ts). [FileWatcherManager](../src/main/file-watcher-manager.ts) keys subscriptions by resolved directory and options.
- **Enforcement:** Check two tasks on one checkout, two separate worktrees, and release of one versus the last consumer. See [Git state](../src/renderer/src/stores/__tests__/gitStateStore.test.ts), [idle unload](../src/renderer/src/contexts/__tests__/TasksContext.unload.test.tsx) and [watcher tests](../src/main/__tests__/file-watcher-manager.test.ts).
- **Exceptions:** A task ID still identifies the task executing a command (DP-2). Sharing a directory does not share conversation history or tool grants.

## Reference cases

| ID | Task | Expected decision | Evidence |
| --- | --- | --- | --- |
| RC-1 | Let reviewers send findings above a chosen severity to the reviewed task. | Filter and send in Run Review, without a new core setting (DP-1). | [96bb935e4](https://github.com/magiksoft/aider-desk/commit/96bb935e4) |
| RC-2 | An extension provider requests native tool consent on an autonomous task. | Use host approval and honor an extension veto even in autonomous mode (DP-3). | [efefb02ef](https://github.com/magiksoft/aider-desk/commit/efefb02ef) |
| RC-3 | Agent compaction returns a partial reply after cancellation. | Keep the original conversation; do not install the partial summary (DP-6). | [PR #1052](https://github.com/magiksoft/aider-desk/pull/1052) |
| RC-4 | OpenLLM cloud users set a base URL in the environment but discovery still uses localhost. | Share one adapter resolver across discovery, Agent and Aider: explicit profile, then environment, then local default (DP-7). | [PR #993 correction](https://github.com/magiksoft/aider-desk/pull/993#discussion_r4518306389) |
| RC-5 | Make terminal startup cancellable and retryable while AiderDesk keeps owning PTY sessions. | Use a local `ghostty-web` helper; the reviewer rejected `@openclaw/libterminal` (DP-8). | [PR #989](https://github.com/magiksoft/aider-desk/pull/989) |

## Changes

| Date | Change | Reason |
| --- | --- | --- |
| 2026-12-30 | Added DP-1 through DP-9 and RC-1 through RC-5. | Make recurring decisions from the vision, ADRs and review history easy to apply. |
| 2026-12-30 | Revised DP-1, DP-2, DP-4, DP-5 and DP-7 through DP-9; added DP-10. | Account for extension extraction, task ownership, dependency tradeoffs and shared checkout lifetimes in main history. |
| 2026-12-31 | Confirmed DP-8. | Maintainer confirmed that a dependency should justify its maintenance cost. |
