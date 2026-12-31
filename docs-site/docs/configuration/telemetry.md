---
title: "Telemetry"
sidebar_label: "Telemetry"
---

# Telemetry in AiderDesk

AiderDesk uses anonymous telemetry (via PostHog EU at `https://eu.i.posthog.com`) to understand how the application is used and identify areas for improvement. For full details on data handling, third-party providers, retention, and deletion, see the [AiderDesk Privacy Policy](/privacy).

## Anonymity and Privacy

All product telemetry collected by AiderDesk is **anonymous**. We do not collect any personally identifiable information (PII), source code, file paths, prompt content, model responses, or API keys. The `distinctId` used for telemetry is a randomly generated UUID stored locally in AiderDesk's configuration and is not linked to any personal identity.

Usage telemetry is **disabled by default**. You can enable or disable it during onboarding or at any time in **Settings → About → Telemetry**.

![Telemetry toggle in the About settings page](../images/cfg-about-telemetry.png)

> Self-built versions of AiderDesk without `POSTHOG_PUBLIC_API_KEY` configured do not send any PostHog telemetry.

## Opt-in Usage Events (`telemetryEnabled`)

When **Telemetry** is enabled in settings, AiderDesk captures the following events under your local `distinctId`:

*   **`telemetry-enabled` / `telemetry-disabled`**: Sent when you toggle telemetry in settings.
*   **`project-opened`**: Sent when a project is opened.
    *   `count`: Total number of projects currently open.
    *   `os`, `appVersion`: Operating system and AiderDesk version.
*   **`project-closed`**: Sent when a project is closed.
    *   `count`: Total number of projects remaining open.
*   **`run-prompt`**: Sent when a prompt is run.
    *   `mode`: The mode in which the prompt was run (e.g., `code`, `ask`, `agent`...).
    *   `provider`: The agent provider type (e.g., `anthropic`, `openai`), when running in an agent mode. Provider profile IDs and credentials are not included.
    *   `model`: The selected agent model, including any task-level override, when running in an agent mode.
    *   `mainModel`, `weakModel`, `architectModel`: Configured Aider models, when available.
    *   Model identifiers include the provider type rather than a provider profile ID where applicable. Unavailable model fields are omitted or null; prompt content and API keys are never included.
*   **`agent-run`**: Sent when an agent run is initiated.
    *   `os`, `appVersion`: Operating system and AiderDesk version.
    *   `provider`, `model`: Agent provider type and selected model (including task-level override). Provider profile IDs and credentials are not included.
    *   `maxIterations`: Configured maximum number of iterations.
    *   `customInstructionsDefined`: Whether custom instructions were provided.
    *   `useAiderTools`, `usePowerTools`, `useTodoTools`, `includeContextFiles`, `includeRepoMap`: Feature toggle booleans.
    *   `autonomyMode`: The task's autonomy mode (`manual`, `guided`, or `autonomous`).
    *   `enabledMcpServersCount`, `totalMcpServersCount`: Counts of enabled and total configured MCP servers.
*   **`custom-command-run`**: Sent when a custom command is run.
    *   `commandName`: The name of the custom command.
    *   `argsCount`: The number of arguments provided to the command.
    *   `mode`: The active mode.
*   **`terminal-created`**: Sent when a new terminal instance is created.
*   **`extensions-loaded`**: Sent when the extension system is initialized on startup.
    *   `totalExtensions`, `globalExtensions`, `projectExtensions`, `enabledExtensions`, `disabledExtensions`: Extension counts.
*   **`extension-installed` / `extension-uninstalled`**: Sent when an extension is installed or uninstalled.
    *   `extensionName`: The name of the extension.
    *   `location`: Where the extension was installed or uninstalled (`global` or `project`).
*   **One-time activation milestones**: `project-first-added`, `agent-first-run`, and `provider-configured` (sent once per installation with `os`, `appVersion`, provider/model metadata where applicable, and elapsed seconds since first launch).

## Always-On Anonymous Events

In official builds where PostHog is configured, the following non-content events are sent regardless of the `telemetryEnabled` setting:

*   **`identify`**: Sent when the telemetry client initializes on startup (`distinctId`, `os`, `version`, `appType`).
*   **Onboarding funnel (`onboarding-*`)**: Sent once during initial setup (only while onboarding is not yet completed) to measure setup completion: `onboarding-started`, `onboarding-step-completed`, `onboarding-path-selected`, `onboarding-provider-added`, `onboarding-provider-skipped`, `onboarding-finished`, and `onboarding-abandoned`.
*   **Aggregate extension counts (`extension-installed` / `extension-uninstalled`)**: Sent under a shared non-user identifier (`aiderdesk-global`) with `extensionName`, `os`, `appVersion`, and `appType` to count extension adoption without tying it to an individual installation.

## Source Code Transparency

We believe in transparency. You can review the exact telemetry collection code in our open-source repository: [src/main/telemetry/telemetry-manager.ts](https://github.com/magiksoft/aider-desk/blob/main/src/main/telemetry/telemetry-manager.ts).

## Agent and Aider Message Telemetry

Beyond the anonymous usage data, AiderDesk also supports collecting detailed telemetry for Agent and Aider messages. This allows users to gain deeper insights into their AI interactions, including token usage, costs, and model responses, by integrating with OpenTelemetry-compatible tracing systems.

For detailed setup instructions and information on supported providers, please refer to the [OpenTelemetry Integration Guide](../advanced/open-telemetry).

---

Your contribution through anonymous telemetry helps us build a better AiderDesk for everyone. Thank you!
