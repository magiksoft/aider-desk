# Run review

Install **Run review** from the AiderDesk marketplace. When a task is in **Ready for Review**, click **Run review** to open an independent review in a fresh child task. Nothing starts automatically on a state change. **Review changes** still opens the diff directly and **Mark as done** remains your decision.

## Independent review

The child task starts in **Autonomous** mode with empty conversation and file context (not a fork of the implementation chat). It shares the task's project directory or **existing** worktree so staged, unstaged, and untracked changes are immediately visible.

The default **Run review** request combines your configured prompt with concise task context: the task name, base branch (when using a worktree), and original user request. Custom actions send only their configured prompt or command as-is.

## Configuration

Use **Run review ▾ → Configure** (or project extension settings) to configure per-project settings:

- **Run review (Default action)**: Non-removable default action with configurable **Agent profile** (defaults to `reviewer`, including project-level profiles), optional **Model** override, and **Prompt or command**.
- **Custom actions**: Add up to 20 per-project actions, each with its own **Label**, optional **Agent profile** override, optional **Model** override, and **Prompt or command**.

Prompts can be:
- Plain review instructions (e.g. `Check edge cases and missing regression tests for the changed behavior.`)
- Skill commands (e.g. `/skill:aider-desk-review`)
- Registered custom or extension slash commands (e.g. `/run-dev`, `/workflow verify`)

Model resolution order: action's configured model → default action's configured model → resolved agent profile's model → parent task's model.

Before dispatching a non-skill slash command, the extension shows the command and checkout path for confirmation.

Settings are saved in the extension's `config.json`, keyed by project directory.
