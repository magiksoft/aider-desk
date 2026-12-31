# Antigravity ACP

Use the [Antigravity CLI](https://antigravity.google/docs/install?tab=cli) (`agy`) as an AiderDesk agent provider through the Agent Client Protocol.

## Requirements

- Antigravity CLI on PATH (or set the executable in the extension settings): `curl -fsSL https://antigravity.google/cli/install.sh | bash`
- Sign in once: `agy acp --login` (uses your Google account; Free/Pro/Ultra plans work)

## What it does

- Launches `agy acp` with an isolated CLI profile (`~/.gemini/antigravity-cli/aiderdesk`), per-session worker processes, terminal sandbox, and strict tool permissions.
- Streams agent responses and reasoning into the AiderDesk chat.
- Translates Antigravity native tools (`read_file`, `write_file`, `edit_file`, `run_command`) into AiderDesk power tools so the UI renders them like built-in ones; unknown tools fall back to a generic `antigravity---*` view.
- Shows Antigravity's permission requests as AiderDesk approvals when it submits them. Note: Antigravity may execute some actions itself without requesting approval; its strict mode keeps that to a minimum.
- Optionally shares enabled AiderDesk tools with Antigravity via a local HTTP MCP bridge (call them like any other tool).
- Shows your Antigravity plan quota in the task usage info bar: weekly and 5-hour limit remaining per model group (from `agy usage`), with reset times on hover.
- Saves the session ID in task metadata before sending the prompt. Follow-ups resume the conversation across CLI processes, task reopens, interruptions and AiderDesk restarts. If only `session/load` is available, replayed messages are not displayed again.
- Starts a separate session for forks, changed or compacted history, a different workspace or model, or a missing CLI session. Retained conversation text and tool exchanges are included once as a labeled transcript in the first prompt, not as native ACP messages. Cleared conversations start without prior history.

## Notes

- Model availability depends on your Antigravity plan; refresh the model library after signing in.
- Reasoning effort maps to the `thought_level` session config.
