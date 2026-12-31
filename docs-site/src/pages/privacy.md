---
title: Privacy Policy
description: Privacy Policy for AiderDesk and aiderdesk.dev, published by Magiksoft s.r.o.
---

# AiderDesk Privacy Policy

**Last updated:** December 31, 2026

This Privacy Policy explains how **Magiksoft s.r.o.** ("Magiksoft", "we", "us") handles data in connection with **AiderDesk** (the desktop and headless/server application) and the **aiderdesk.dev** website.

AiderDesk is a local-first, open-source developer tool. Your source code, prompts, API keys, and task history stay on your machine unless you configure AiderDesk to send them to a third-party service (such as an LLM provider, MCP server, or tracing backend).

---

## 1. Data Controller & Contact

- **Publisher / Data Controller:** Magiksoft s.r.o.
- **Privacy Contact:** [wladimiiir@gmail.com](mailto:wladimiiir@gmail.com)
- **Source Code:** [github.com/magiksoft/aider-desk](https://github.com/magiksoft/aider-desk)

---

## 2. Data Stored Locally on Your Device

By default, AiderDesk stores application and workspace data locally on your machine:

- **Provider credentials and settings:** API keys, provider configurations, and app preferences stored in your local AiderDesk configuration directory (or read from your local environment variables). MCP OAuth tokens are encrypted using your operating system's credential storage (`safeStorage`) when available.
- **Workspace and task data:** Chat history, task metadata, to-do lists, context file selections, local SQLite databases (`aider-desk.db`, `memory.db`), and local vector embeddings.
- **Application logs:** Diagnostic logs written to your local AiderDesk logs directory.
- **Anonymous installation ID:** A randomly generated UUID (`userId` / `distinctId`) stored in local settings for anonymous telemetry.

Magiksoft does **not** have access to your local configuration files, API keys, repositories, prompts, chat history, or logs.

---

## 3. Data Sent to Third-Party Services You Configure

AiderDesk connects directly from your device to external services that **you** choose and configure. Magiksoft does not proxy, intercept, or store this traffic:

- **AI / LLM Providers:** When you submit prompts or run agent/Aider tasks (or use voice control), AiderDesk sends your prompts, selected repository files, repository maps, conversation history, and/or audio directly to the LLM provider(s) you configured (such as OpenAI, Anthropic, Google Gemini / Vertex AI, AWS Bedrock, Azure OpenAI, DeepSeek, Mistral, Groq, OpenRouter, or a local/self-hosted model server). Your provider API keys are transmitted only to the corresponding provider endpoint for authentication.
- **MCP Servers & Extensions:** If you configure Model Context Protocol (MCP) servers or install community/custom extensions, those servers and extensions run according to their own code and may transmit data to external services you connect them to.
- **Optional Tracing (OpenTelemetry / Langfuse / Custom PostHog):** Disabled by default. If you configure `LANGFUSE_*` or `POSTHOG_API_KEY` environment variables, AiderDesk exports detailed agent and Aider traces (including prompts, model responses, token counts, and costs) directly to your configured tracing endpoint.
- **Optional Remote Access (Server Mode & Cloudflare Tunnel):** Disabled by default. If you enable AiderDesk's built-in server or Cloudflare Tunnel (`cloudflared`), traffic is routed according to your network/tunnel configuration.

Data transmitted to third-party services you configure is governed by those services' respective privacy policies.

---

## 4. Telemetry in AiderDesk

Official builds of AiderDesk include an anonymous telemetry integration powered by **PostHog EU Cloud** (`https://eu.i.posthog.com`). Self-built versions without `POSTHOG_PUBLIC_API_KEY` do not send PostHog telemetry.

We do **not** collect source code, file paths, prompt content, LLM responses, API keys, or personally identifiable information (PII) in product telemetry. You can inspect the exact implementation in [src/main/telemetry/telemetry-manager.ts](https://github.com/magiksoft/aider-desk/blob/main/src/main/telemetry/telemetry-manager.ts).

### 4.1 Opt-in Usage Telemetry (`telemetryEnabled`)

Usage telemetry is **disabled by default** and can be enabled or disabled during onboarding or at any time in **Settings → About → Telemetry**.

When enabled, AiderDesk sends anonymous events tied to your random local `distinctId`:

- **Settings changes:** `telemetry-enabled`, `telemetry-disabled`
- **Project activity:** `project-opened`, `project-closed` (open project counts, OS, app version)
- **Prompt & agent runs:** `run-prompt`, `agent-run` (mode, provider type name, model name, iteration limit, feature/tool boolean flags, autonomy mode, MCP server counts — never prompts, file contents, or credentials)
- **Features & activation:** `custom-command-run` (command name, argument count, mode), `terminal-created`, `extensions-loaded` (extension counts), `extension-installed` / `extension-uninstalled` (extension name, global/project location), and one-time activation milestones (`project-first-added`, `agent-first-run`, `provider-configured` with elapsed time since first launch)

### 4.2 Always-On Anonymous Product Telemetry

In official builds where PostHog is configured, a limited set of non-content events is sent regardless of the `telemetryEnabled` toggle:

- **App startup identification (`identify`):** Sends the random local `distinctId` along with `os`, `version`, and `appType` (`electron` or `docker`).
- **One-time onboarding funnel (`onboarding-*`):** During initial setup (before onboarding is marked finished), sends `onboarding-started`, `onboarding-step-completed`, `onboarding-path-selected`, `onboarding-provider-added`, `onboarding-provider-skipped`, `onboarding-finished`, and `onboarding-abandoned` with step/path/provider-type metadata and duration. These stop permanently once onboarding completes.
- **Aggregate extension counts:** When installing or uninstalling an extension, sends `extension-installed` or `extension-uninstalled` under a shared non-user identifier (`aiderdesk-global`) with `extensionName`, `os`, `appVersion`, and `appType`.

See the [Telemetry Documentation](/docs/configuration/telemetry) for a full event breakdown.

---

## 5. Routine Network Requests for App Functionality

To keep the application functional and up to date, AiderDesk may make standard HTTPS requests to:

- **GitHub Releases (`github.com`):** Checking for and downloading AiderDesk updates (when auto-update is enabled), downloading helper binaries (`uv`, `ripgrep`), and fetching the default extension catalog or extension repositories.
- **Model Metadata (`models.dev`):** Fetching public model metadata (`https://models.dev/api.json`).
- **Package & Model Registries (`pypi.org`, Hugging Face, `esm.sh`):** Installing Python/Aider dependencies, downloading local embedding models when local memory is enabled, or loading extension libraries.

These requests expose standard network metadata (such as IP address and User-Agent) to the respective hosts as part of normal HTTP communication.

---

## 6. Website (`aiderdesk.dev`)

When you visit `https://aiderdesk.dev`:

- **Website analytics:** We use PostHog EU Cloud (`https://eu.i.posthog.com`) with autocapture and session recording disabled to measure basic visits and landing-page interactions (such as waitlist form submissions).
- **Early-access waitlist (Teams & Cloud):** If you voluntarily join the waitlist, we collect the email address and product preference you submit and store it in the EU via **Appwrite Cloud** (`aiderdesk-waitlist.fra.appwrite.run`). We use it solely to measure interest and contact you about early access.
- **Web fonts:** Pages load fonts from Google Fonts (`fonts.googleapis.com` / `fonts.gstatic.com`).

---

## 7. Subprocessors

Magiksoft uses the following subprocessors to operate AiderDesk telemetry, distribution, and the `aiderdesk.dev` website:

| Subprocessor | Purpose | Region / Endpoint |
| --- | --- | --- |
| **PostHog** | Anonymous app telemetry and basic website analytics | EU (`eu.i.posthog.com`) |
| **Appwrite** | Storage of voluntary early-access waitlist submissions from `aiderdesk.dev` | EU / Frankfurt (`fra.appwrite.run`) |
| **GitHub** | Source hosting, release downloads / auto-updates, and default extension catalog | Global (`github.com`) |

Third-party AI providers, MCP servers, and observability tools configured by you act as independent services under your own agreements with them.

---

## 8. Data Retention & Deletion

- **Local data:** Stored on your device until you delete it. You can delete tasks inside AiderDesk, remove `.aider-desk/` folders inside your repositories, or delete AiderDesk's local application data and configuration directories to remove all locally stored settings, credentials, databases, and logs.
- **Telemetry data:** Retained in PostHog EU in anonymous form to analyze product usage and stability trends. You can disable optional usage telemetry at any time in **Settings → About → Telemetry**, and you can reset your local `distinctId` by deleting AiderDesk's local configuration store. To request deletion of events associated with a specific `distinctId` (found as `userId` in your local AiderDesk config), email [wladimiiir@gmail.com](mailto:wladimiiir@gmail.com).
- **Waitlist emails:** Retained only while evaluating or rolling out early access for AiderDesk Teams and Cloud, or until you ask us to delete your email. To unsubscribe or request deletion at any time, email [wladimiiir@gmail.com](mailto:wladimiiir@gmail.com).

---

## 9. Your Privacy Rights

If you are located in the European Economic Area (EEA), the United Kingdom, or another jurisdiction with applicable data protection laws (including GDPR), you have the right to request access to, correction of, or deletion of personal data we hold about you (such as a waitlist email address or data linked to a `distinctId` you provide), as well as to restrict or object to processing and to lodge a complaint with your local data protection authority.

To exercise any of these rights or ask questions about this policy, contact [wladimiiir@gmail.com](mailto:wladimiiir@gmail.com).

---

## 10. Changes to This Policy

We may update this Privacy Policy as AiderDesk evolves. Changes will be published at `https://aiderdesk.dev/privacy` with an updated "Last updated" date and tracked publicly in the [AiderDesk repository](https://github.com/magiksoft/aider-desk).
