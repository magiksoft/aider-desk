# AiderDesk Privacy Policy

The canonical, current Privacy Policy for AiderDesk (published by **Magiksoft s.r.o.**) is published at:

**https://aiderdesk.dev/privacy**

The source file for the published policy lives in this repository at [docs-site/src/pages/privacy.md](docs-site/src/pages/privacy.md).

## Summary

- **Local-first:** Your source code, prompts, chat history, API keys, SQLite databases, and logs are stored locally on your machine.
- **Third-party services you configure:** Prompts, project context, and credentials are sent directly from your device to the LLM providers, MCP servers, or optional tracing backends (OpenTelemetry / Langfuse) that you configure. Magiksoft does not proxy or store this data.
- **Anonymous telemetry:** Official builds send anonymous product telemetry to PostHog EU (`eu.i.posthog.com`) — opt-in usage telemetry (`Settings → About → Telemetry`, off by default) plus limited always-on non-content events (startup `identify`, one-time onboarding funnel, and aggregate extension install/uninstall counts under `aiderdesk-global`). No source code, prompts, file paths, or credentials are collected. See [src/main/telemetry/telemetry-manager.ts](src/main/telemetry/telemetry-manager.ts) and [Telemetry Documentation](docs-site/docs/configuration/telemetry.md).
- **Website & waitlist:** `aiderdesk.dev` uses minimal PostHog EU analytics (no autocapture or session recording) and stores voluntary early-access waitlist emails in Appwrite EU.
- **Contact & deletion requests:** Email [wladimiiir@gmail.com](mailto:wladimiiir@gmail.com).
