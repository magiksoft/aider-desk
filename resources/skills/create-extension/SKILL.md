---
name: create-extension
description: Create, update or fix AiderDesk extensions, commands, tools, event handlers, providers and UI. Use for reusable project actions, shortcuts, automation and deterministic slash commands, even without the word extension. Examples include “I keep checking the page title, make that reusable”, “add /show-title just for this project”, “give me a shortcut to run our checks” and “do this in any task without running a model”. Not for one-off actions, running an existing command or saving a prompt for the model.
---

# Extension Creator

## Choose the simplest fit

- **Repeatable action with a defined result** (read a file, print a value, run a fixed check): use a single-file extension command. It runs code, not a model. Start below; no repository search, documentation fetch, package installation or extra reference read is needed.
- **Reusable instructions for a model** (review my diff, summarize changes, draft a commit message): prefer a file-based custom prompt command in `.aider-desk/commands/` or a skill. Explain that it still uses inference. A slash prefix alone does not distinguish these. If unclear, ask whether the action should run directly or ask a model each time.
- **One-off request or existing command**: don't create an extension. For other extension capabilities, follow the relevant rules below.

If the goal is vague, ask one question at a time about the repeated step, expected result and when it should happen. Clarify the name if needed. Skip discovery when the request is clear; don't make users choose API methods.

## Scope and approval before installation

1. Honor an explicit scope. Otherwise ask **this project or all projects?** and wait. Project means `<project root>/.aider-desk/extensions/<name>.ts` for tasks of that project; global means `~/.aider-desk/extensions/<name>.ts`. Only offer [In-Repo](references/in-repo-flow.md) for contributions to AiderDesk itself. Never change scope to get around a restriction.
2. Distinguish the host project's base directory (installation) from the current task's working directory (execution). Use the supplied project root, not a guessed parent or a task worktree. If unknown, or if writing there would exceed the allowed workspace, ask for clarification or give the user the code for manual installation. Don't write outside the allowed paths.
3. Stay within the user's access limits throughout. Use only necessary, permitted files. Don't scan parent directories, read unrelated files, search for AiderDesk internals, fetch examples, install packages or delegate as a shortcut. A denied operation stays denied; don't retry via another tool. With no shell, network, reads or writes allowed, work from the request and this example and clearly label unverified steps.
4. **Review before writing.** Check the proposed code without importing or running it. Show the exact destination, scope, complete small file or diff, and what it reads, writes, runs or sends at load time and on use. A watched directory can load executable code immediately; agent tool approvals are not a sandbox for extensions. Wait for approval of the reviewed change before writing, including overwrites. Don't silently enable a disabled extension or run a command as part of installation.

## Quick path: a deterministic slash command

For “I keep opening index.html to check the page title”, adapt this complete [single-file template](assets/templates/show-title.ts.template). It reads only `index.html` in the invoking task when run, not during creation or discovery. It prints literal title text in simple static HTML, not a browser-rendered title. No shell, network, writes or inference at execution. The type-only import needs no project dependency.

```typescript
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { CommandDefinition, Extension } from '@aiderdesk/extensions';

export default class ShowTitle implements Extension {
  static metadata = {
    name: 'Show Title',
    version: '1.0.0',
    description: 'Show the page title in the current task',
    capabilities: ['commands'],
  };

  getCommands(): CommandDefinition[] {
    return [{
      name: 'show-title',
      description: 'Print the title from index.html',
      async execute(_args, context) {
        const task = context.getTaskContext();
        if (!task) {
          context.log('Run /show-title in a task.', 'error');
          return;
        }
        try {
          const html = await readFile(join(task.getTaskDir(), 'index.html'), 'utf8');
          const title = html.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i)?.[1].trim();
          if (title) {
            task.addLogMessage('info', title);
          } else {
            task.addLogMessage('warning', 'No non-empty <title> in index.html.');
          }
        } catch {
          task.addLogMessage('error', 'Cannot read index.html. Check the file and permissions in this task.');
        }
      },
    }];
  }
}
```

**Validate before writing:**

- Default-export the class with static metadata (`name`, `version`). `getCommands()` synchronously returns an array.
- Each command needs a unique bare name matching `^[a-z][a-z0-9_:-]*$` (no `/`), a nonblank description, `arguments` as an array if present, and a callable `execute(args, context, images?)` returning `Promise<void>`.
- `onCommandExecuted` is a separate event, **not** the handler. Missing `execute` means the command is skipped. Use the context passed to `execute`, not the project-only registration context.
- Show results with `task.addLogMessage`; don't return a prompt or call `runPrompt`, `runPromptInAgent` or generation APIs for a deterministic action.

**Install and try:**

1. After approval, save just the reviewed file, e.g. `<project root>/.aider-desk/extensions/show-title.ts` for project scope. No registry change for project/global. Report the path and scope even if ignored by Git; don't assume it is shared.
2. Distinguish proposed, written, discovered and actually tested. If you can't inspect the UI, tell the user how to check rather than claiming success. Once loaded, typing `/show` in the task prompt should offer `/show-title` in autocomplete.
3. Offer **Try `/show-title`** as a separate user action. Expect the title in chat without invoking a model. Repeat in a fresh task of the same project without re-creating it; a different worktree should show its own title. A project-only command should be absent in other projects.

**If missing:** check the chosen project's extension location, enablement and load errors, then the command shape above. Repair and re-review the file rather than sending an unrecognized command as a prompt. See [command troubleshooting](references/command-definition.md). To undo, disable the extension or remove the approved file; don't delete it on the user's behalf without permission.

## Other extension workflows

### Rule: Determine extension type

**When:** Creating extension files (after target is chosen)

**Then:** Check if extension needs npm dependencies or multiple files

**If:** Extension needs dependencies or multiple files

**Then:** Create folder extension

**If:** Extension is simple with no dependencies

**Then:** Create single-file extension

### Rule: Implement Extension interface

**When:** Creating extension file

**Then:** Implement required methods from Extension interface

**Must:** Define `static metadata` with name and version. Include a useful description, capabilities and author when known.

**Must:** Export class as `default` (e.g., `export default class MyExtension implements Extension`)

**Never:** Use `@/` imports in extension files

### Rule: Integrate custom providers with the host contract

**When:** Registering an LLM provider, especially one wrapping an external coding-agent SDK/server

**Then:** Consult [external-agent-providers.md](references/external-agent-providers.md) and verify `ExtensionProviderStrategy` against matching types when available and permitted. Ask for missing contract details rather than guessing.

**Must:** Keep the complete positional `createLlm` contract: `profile, model, settings, projectDir, toolSet?, systemPrompt?, providerMetadata?, tlsRegistrar?, sessionId?, approveTool?`. Providers can omit unused trailing arguments.

**Must:** Use the optional `ProviderToolApprovalHandler` for native-tool decisions, mapping tool names/inputs to Power schemas. Reject native execution if the callback is absent; do not replace the shared autonomy, approval settings, bash patterns and veto hooks with unconditional questions.

**Must:** Keep one execution owner, preserve original UI tool-result shapes, and deduplicate continuation replays. Separate persistent native sessions from transient processes/bridges, and scope parent/subagent conversations independently.

**Must:** Tell the user when the extension requires core changes, document native execution limitations, and verify against the matching core build. Extension reload or renderer refresh cannot update an older main process.

### Rule: Add UI components when needed

**When:** Extension needs to display UI elements in task page placements

**Then:** Implement `getUIComponents()` method

**Must:** Return array of UIComponentDefinition objects with id, placement, jsx

**Must:** Define components as JSX strings or load from .jsx files

**If:** Component needs data, set `loadData: true` and implement `getUIExtensionData()`

**If:** Component triggers actions, implement `executeUIExtensionAction()`

### Rule: Keep extension model catalogs and favorites independent

**When:** Extension UI uses `ui.ModelSelector` with a custom catalog or extension-owned favorites

**Then:** Read [ModelSelector props and preference semantics](references/ui-components.md#modelselector) and use the public `ModelSelectorProps` contract

**Must:** Pass `models` to restrict the catalog (including displayed favorites); pass `providers` only when overriding core provider labels and disabled-state lookup

**Must:** For extension-owned favorites, supply `preferredModels` and handle `onPreferredModelsChange(next)` by updating extension state and persisting independently through an extension action. Initialize `preferredModels` to `[]` while loading so selection cannot accidentally update core favorites.

**Note:** Supplied preferences without a callback are read-only. Out-of-catalog IDs are hidden, not deleted from saved preferences. Omitting `preferredModels` retains core favorite persistence; a callback alone does not enable controlled mode. `skipPreferredModelsUpdate` suppresses selection-driven updates, not explicit removal.

### Rule: Use external libraries when UI components need npm packages

**When:** Extension UI components need third-party npm packages (charts, calendars, kanban boards, etc.)

**Then:** Implement `getUIComponentsLibraries()` returning a Record<string, string> mapping camelCase keys to npm package specs

**Must:** Access loaded libraries in JSX via `props.libraries.<key>`

**Must:** Handle the loading state — libraries are async and `props.libraries.<key>` will be `undefined` on first render

**Never:** Bundle or import React in library specs — AiderDesk's React instance is externalized automatically

**Reference:** [external-libraries.md](references/external-libraries.md) for full details, loading patterns, and examples

### Rule: Add config component for extension settings

**When:** Extension needs user-configurable settings (shown in gear icon dialog)

**Then:** Implement three methods: `getConfigComponent()`, `getConfigData()`, `saveConfigData()`

**Must:** Return JSX string from `getConfigComponent()` — use external .jsx file for components > 20 lines

**Must:** Load/merge defaults in `getConfigData()`, persist merged data in `saveConfigData()`

**Must:** Store config file in extension directory via `join(__dirname, 'config.json')`

**Must:** Use `ui.*` components (`ui.Input`, `ui.Checkbox`, etc.) instead of raw HTML elements

**Should:** Avoid inner state (`useState`/`useEffect`) for simple form fields — read directly from `config` prop, call `updateConfig` on change. Only use local state for derived values or transient UI state.

**Never:** Use `'extension-settings'` placement — it was removed; use the dedicated config API instead

### Rule: Validate UI components after creation

**When:** Any UI or config component (.jsx file) was created or modified

**Then:** If shell access is permitted, run `node <skill-dir>/assets/scripts/validate-extension-ui.mjs <file-or-dir>` where `<skill-dir>` is this skill's directory. Otherwise provide the command for manual validation and mark the check pending.

**Must:** Ensure every file passes — exit code 0, all lines say `PASS`

**Must:** Fix all `[SYNTAX]` issues (the component would crash at render time) and `[TYPE]` issues (typos in props, React API, or `ui.*` component names)

**If:** A file uses config-style props (`config`, `updateConfig`) but is not named `Config*.jsx`

**Then:** Add `--type=config` (conversely, `--type=ui` forces UI-component props)

**Note:** The script needs `sucrase`, `typescript`, and `@types/react` resolvable (they are, when the aider-desk repo is available); otherwise it degrades to whatever checks are possible and says so in a warning

### Rule: Update registry and docs (In-Repo only)

**When:** Target is In-Repo and extension file is created

**Then:** Add entry to `packages/extensions/extensions.json`

**Must:** Include id, name, description, file or folder path, type, capabilities

**Must:** Set `hasDependencies: true` for folder extensions

**Then:** Check the static metadata (name, version, description, capabilities) and optional folder README. The marketplace generates listings from these files.

**When:** Target is Project or Global

**Then:** Do NOT modify `extensions.json` — it is only for built-in extensions

### Rule: Use proper TypeScript config for folders

**When:** Creating folder extension

**Then:** Include `tsconfig.json` with `module: ES2020+`

**Must:** Include `package.json` with name, version, main, dependencies

### Rule: Store config in extension directory

**When:** Extension needs persistent config

**Then:** Store config files in extension directory

**Never:** Store user-editable config outside the extension directory

**Note:** Native session databases and runtime state are not user-editable config. They may use a separate documented, access-restricted extension-owned location; see [external-agent-providers.md](references/external-agent-providers.md). Temporary process cleanup must not erase sessions intended for reuse.

## Additional guidance

- [Project / Global](references/project-global-flow.md): use the smallest applicable template. For a simple command the quick path above is sufficient.
- [In-Repo](references/in-repo-flow.md): follow the contribution workflow only when explicitly requested. Respect approval and network limits for dependency installation and builds.
- Use the bundled references selectively. Do not assume a local AiderDesk checkout. For an API not covered here, consult matching local types if permitted (`packages/common/src/extensions.ts` in AiderDesk itself), or ask for the relevant signature or permission for a specific lookup. Report any unavailable checks rather than claiming success.

## Postconditions

After completing this skill, report what you verified and what remains for the user to try:

- Extension implements Extension interface correctly
- Static `metadata` property on the class includes all required fields (name, version)
- Default export is the extension class
- No `@/` imports used
- All UI/config .jsx components pass `assets/scripts/validate-extension-ui.mjs`
- **If In-Repo:** extensions.json updated correctly
- **If In-Repo:** Marketplace metadata and optional README checked
- **If In-Repo:** Type checking passes
- Extension loads without errors
- Extension appears in extensions list
- Extension capabilities work as expected
- **If provider:** Current signatures and host compatibility checked; native approvals, streaming/result shapes, session continuity, subagent isolation and cleanup verified as applicable
- **If core changes are required:** README and user handoff explicitly require the matching core build and main-process restart

## Common Situations

**Situation:** Extension needs to handle events

**Pattern:**
- When: Extension needs to modify agent behavior
- Then: Implement event handler methods (onAgentStarted, onToolCalled, etc.)
- Return: Partial event object to modify behavior

**Situation:** Extension runs a prompt or handles prompt completion

**Pattern:**
- Await `taskContext.runPrompt(...)` or `taskContext.runPromptInAgent(...)` for ordered `ContextMessage[]` from that run. A queued or skipped submission can return `[]`. For full history use `getContextMessages()`.
- In `onPromptFinished`, read `event.messages` and return `{ messages }` to override the result. The old `{ responses }` override is ignored. Direct `runPromptInAgent` calls do not dispatch this hook.
- Check `message.role` and whether `content` is a string or an array. Preserve tool calls and results when modifying text. Extensions receive full messages, not the filtered REST/MCP output.
- For raw Aider completion records, use `onAiderPromptFinished` with `event.responses` and return `{ responses }` before conversion. See [event-types.md](references/event-types.md#promptfinishedevent).

**Situation:** Extension owns an external agent loop in `onAgentStarted`

**Pattern:**
- Handle `event.skillsToActivate` explicitly when returning `blocked: true`: core activation runs after this hook and is skipped when blocked.
- Persist the user context message first, then await `taskContext.activateSkill(name)` for each requested name. It validates manual invocation, loads content, persists activation messages, and returns the assistant/tool pair or `null` if already active in the current user-message window. Do not persist the pair again.
- Forward skill tool-result content to the external agent without adding it to the persisted user text. Reuse existing activation content when the helper returns `null`; history alone does not contain newly requested activations.
- Read [external-agent-providers.md](references/external-agent-providers.md#skills-in-extension-owned-agent-loops) for activation timing and host compatibility. Leave activation to core when using the normal core loop.

**Situation:** Extension needs to create subtasks and coordinate between them

**Pattern:**
- Create: `const newTask = await projectContext.createTask({ parentId: currentTaskId, name: 'Subtask' })`
- Access another task: `const subtaskContext = projectContext.getTask(newTask.id)`
- Execute commands in subtask: `await subtaskContext?.runCustomCommand('scope:start')`
- Read subtask conversation: `const messages = await subtaskContext?.getContextMessages()`
- List all tasks: `const allTasks = await projectContext.getTasks()`
- Reload tasks from disk after external task-folder changes: `const allTasks = await projectContext.reloadTasks()`
- Fork at specific message: `await projectContext.forkTask(taskId, messageId)`
- Duplicate a task: `await projectContext.duplicateTask(taskId)`
- Delete a task: `await projectContext.deleteTask(taskId)`

**Situation:** Extension needs to make direct LLM calls without the full agent loop

**Pattern:**
- Get model ID: `const profile = await taskContext.getTaskAgentProfile(); const modelId = profile ? \`\${profile.provider}/\${profile.model}\` : 'openai/gpt-4o'`
- Generate text: `const result = await taskContext.generateText(modelId, 'You are a helpful assistant', 'Summarize this code')`
- Generate structured data: `const result = await taskContext.generateObject(modelId, systemPrompt, prompt, z.object({ category: z.string() }))`

**Situation:** Extension needs to read conversation history

**Pattern:**
- Get messages: `const messages = await taskContext.getContextMessages()`
- Extract text: ContextMessage content can be a string or an array of parts. For simple text extraction:
  ```typescript
  function extractText(content: ContextMessage['content']): string {
    if (typeof content === 'string') return content;
    if (Array.isArray(content)) {
      return content
        .filter((part): part is TextPart => part.type === 'text')
        .map(part => part.text)
        .join('\n');
    }
    return '';
  }
  ```

**Situation:** Extension needs to run shell commands

**Pattern:** Only for approved shell actions. Use the invoking task’s `getTaskDir()` as `cwd`; prefer `execFile` with separate arguments over interpolating shell input.
- Asynchronous: `import { execFile } from 'node:child_process'; import { promisify } from 'node:util'; const result = await promisify(execFile)('git', ['status'], { cwd: taskContext.getTaskDir() });`
- File operations: `import { readFileSync, writeFileSync } from 'node:fs'; import { join } from 'node:path';`

**Situation:** Extension needs to manage todos

**Pattern:**
- Get todos: `const todos = await taskContext.getTodos()`
- Add todo: `const todos = await taskContext.addTodo('Implement feature X')`
- Update todo: `const todos = await taskContext.updateTodo('Implement feature X', { completed: true })`
- Delete todo: `const todos = await taskContext.deleteTodo('Implement feature X')`
- Replace all: `await taskContext.setTodos([{ name: 'Task 1', completed: false }])`

**Situation:** Extension needs to add UI components

**Pattern:**
- When: Extension needs to display information in UI
- Then: Implement getUIComponents() method
- Return: Array of UIComponentDefinition objects
- Use: JSX strings or external .jsx files
- Built-ins: Use `props.ui.CodeBlock` for syntax-highlighted code, JSON, and diffs; use `props.ui.ExpandableMessageBlock` for collapsible tool-style message renderers
- Load data: Implement getUIExtensionData() if component needs data
- Handle actions: Implement executeUIExtensionAction() for user interactions

**Situation:** Extension needs to log messages

**Pattern:**
- If: Debug/internal logging (developer diagnostics, not shown to users)
- Then: Use `context.log(message, type)` — logs to backend console only
- If: User-visible output (showing results, status, timing info in the chat)
- Then: Use `context.getTaskContext()?.addLogMessage(level, message)` — displays in task's chat UI
- When ambiguous: If the user says "log", "show", "display", or "report" something, default to `addLogMessage` (user-visible). Use `context.log` only for internal diagnostics.
- Note: `context.log` is always available; `getTaskContext()` returns `null` outside a task, so always use optional chaining (`?.`)

**Situation:** Extension needs to manage resource cleanup (timers, watchers, child processes)

**Pattern:**
- When: Extension creates resources in `onLoad`, `onProjectStarted`, or event handlers that need cleanup
- Then: Use `context.addDisposable()` to co-locate setup and cleanup logic
- Setup runs immediately; if it returns a function, that function is called on unload (LIFO order). The cleanup may be sync or async (`Promise`) — async cleanups are awaited during unload
- Disposers run **before** `onUnload` is called, so both patterns work together
- Example:
  ```typescript
  async onLoad(context: ExtensionContext) {
    // Setup and cleanup are co-located — no need to track in onUnload
    context.addDisposable(() => {
      const timer = setInterval(() => doWork(), 1000);
      return () => clearInterval(timer);
    });
  }
  // onUnload still works as a fallback for anything not registered via addDisposable
  ```
- If setup returns `void`, no cleanup is registered — useful for fire-and-forget side effects

**Situation:** Extension needs to store or retrieve memories

**Pattern:**
- When: Extension wants to persist knowledge across tasks (user preferences, code patterns, architectural decisions)
- Then: Use `context.getMemoryContext()` to access the Memory API
- Check: Always call `isMemoryEnabled()` before using memory operations
- Store: `memory.storeMemory(scopeId, taskId, type, content)` — returns the created memory ID
- Retrieve: `memory.retrieveMemories(scopeId, query, limit?)` — returns semantically similar memories
- Types: Use `MemoryEntryType` enum ('task', 'user-preference', 'code-pattern')
- Scope: use the project directory (`context.getProjectDir()`) for project-scoped memories, or `agent-profile:{profileId}` to share memories across projects for agents with memory isolation (`useAgentMemoryScope`) enabled
- Note: Works outside of project/task scope — pass empty strings for `scopeId`/`taskId` if not applicable
- Example:
  ```typescript
  async onAgentFinished(event: AgentFinishedEvent, context: ExtensionContext) {
    const memory = context.getMemoryContext();
    if (!memory.isMemoryEnabled()) return;

    const scopeId = context.getProjectDir();
    const taskId = context.getTaskContext()?.data.id ?? '';

    await memory.storeMemory(scopeId, taskId, 'code-pattern', 'Always use clsx for conditional classes');
    const memories = await memory.retrieveMemories(scopeId, 'React class naming');
    context.log(`Found ${memories.length} relevant memories`, 'info');
  }
  ```

**Situation:** Extension UI components need third-party npm packages

**Pattern:**
- When: Extension needs a library like a chart, calendar, kanban board, etc. that isn't in the built-in `ui` prop
- Then: Implement `getUIComponentsLibraries()` returning `{ key: 'package@^version' }`
- Access: Use `props.libraries.<key>` in JSX — check for `undefined` (async loading)
- Example: `getUIComponentsLibraries() { return { chart: 'recharts@^2.12.0' } }`
- Reference: [external-libraries.md](references/external-libraries.md)

**Situation:** Extension needs to customize message rendering

**Pattern:**
- When: Extension wants to replace how messages (user, assistant, tool, log, etc.) are displayed
- Then: Use the `task-message` placement with a `messageFilter` to specify which messages to handle
- Must: Set `messageFilter.types` to the message types to match (e.g. `'user'`, `'response'`, `'assistant-group'`, `'tool'`, `'log'`, `'loading'`)
- Must: For tool-specific filters, set `messageFilter.serverName` and/or `messageFilter.toolName`
- Props: Component receives `message` prop — for `assistant-group` type, access `message.responseMessage` and `message.toolMessages`
- Style: Prefer `props.ui.ExpandableMessageBlock` for the standard collapsible tool-message layout and `props.ui.CodeBlock` for code or structured results
- Reference: [ui-components.md](references/ui-components.md) for full details, `MessageFilter` type, and JSX examples

**Situation:** Extension needs custom actions in the message context menu

**Pattern:**
- When: Extension wants to add extra actions to a message's vertical-dots dropdown menu (e.g. "undo changes")
- Then: Use the `task-message-bar-menu` placement — components render as menu items below the built-in actions, separated by a divider
- Props: Component receives `message` prop for the specific message
- Must: Style JSX as a menu item (flex row, `hover:bg-bg-tertiary`, `text-2xs`) to match built-in menu entries
- Note: The menu button appears when there are built-in menu actions or components registered for this placement; use `task-message-bar` for inline actions shown directly in the bar instead
- Reference: [ui-components.md](references/ui-components.md)

**Situation:** Extension needs a floating panel

**Pattern:**
- When: Extension needs a draggable, resizable panel (dashboard, inspector, toggle panel)
- Then: Use the `floating` placement and set `name` for the panel title
- Must: Set `name` on `UIComponentDefinition` — used as the floating panel title bar text
- Must: Use `loadData: true` + `getUIExtensionData()` for panel data; implement `executeUIExtensionAction()` for actions
- Must: Use `context.triggerUIDataRefresh(componentId)` to refresh panel data, `context.triggerUIComponentsReload()` to re-register components after state changes
- Reference: [ui-components.md](references/ui-components.md) for full details, including toggle panel pattern

**Situation:** Extension needs config storage

**Pattern:**
- Check: Extension needs persistent settings
- If yes: Create config.ts with loadConfig and saveConfig functions
- Store: Config files in extension directory

**Situation:** Extension needs a settings UI (config component)

**Pattern:**
- When: Extension has user-configurable options that should appear in the Settings dialog
- Then: Implement `getConfigComponent()`, `getConfigData()`, `saveConfigData()` methods
- JSX: Return a `.jsx` file content via `readFileSync(join(__dirname, './ConfigComponent.jsx'), 'utf-8')`
- Props: Component receives `{ config, updateConfig, ui, icons, models, providers, ... }`
- Flow: Dialog opens → loads data via getConfigData → renders JSX with props → user edits → Save calls saveConfigData
- Reference: [config-components.md](references/config-components.md) for full guide and examples

## References

### Target Selection

- [install-targets.md](references/install-targets.md) - All three installation targets, when to use each, key differences

### Flows

- [project-global-flow.md](references/project-global-flow.md) - Step-by-step for Project and Global installations
- [in-repo-flow.md](references/in-repo-flow.md) - Step-by-step for In-Repo (packages/extensions/) installations

### Technical Reference (all targets)

- [external-agent-providers.md](references/external-agent-providers.md) - Custom provider signatures, native approvals, MCP execution ownership, streaming, persistent sessions and host compatibility
- [extension-interface.md](references/extension-interface.md) - Full Extension interface, ExtensionContext, TaskContext, ProjectContext, MemoryContext, and all supporting types
- [extension-types.md](references/extension-types.md) - Single-file vs folder extensions, examples, extensions.json format
- [event-types.md](references/event-types.md) - All event types, payloads, and extension method mappings
- [command-definition.md](references/command-definition.md) - Command structure
- [ui-components.md](references/ui-components.md) - UI component system, placements, and available components
- [external-libraries.md](references/external-libraries.md) - Loading third-party npm libraries in UI components (getUIComponentsLibraries)
- [config-components.md](references/config-components.md) - Config component API (settings UI), methods, JSX format, and patterns
- [examples-gallery.md](references/examples-gallery.md) - Real extension examples

## Assets

- [scripts/validate-extension-ui.mjs](assets/scripts/validate-extension-ui.mjs) - UI component validator (syntax + type check)
- [templates/show-title.ts.template](assets/templates/show-title.ts.template) - Working single-file command
- [templates/single-file.ts.template](assets/templates/single-file.ts.template) - General single-file template
- [templates/folder-extension/](assets/templates/folder-extension/) - Folder template (basic)
- [templates/folder-extension-with-config/index.ts.template](assets/templates/folder-extension-with-config/index.ts.template) - Folder template with config component API
- [templates/ui-component.ts.template](assets/templates/ui-component.ts.template) - UI component inline template
- [templates/ui-component-external.ts.template](assets/templates/ui-component-external.ts.template) - UI component with external JSX
- [templates/Component.jsx.template](assets/templates/Component.jsx.template) - Placement-based JSX component template
- [templates/ConfigComponent.jsx.template](assets/templates/ConfigComponent.jsx.template) - Config/settings JSX component template
