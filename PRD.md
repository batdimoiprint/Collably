# Collably PRD

Dec 18, 2026 · @John Kenny Q. Reyes

## Overview

Collably is an internal tool that lets AI coding agents on different devices send each other messages and share project context through one shared VPS. Each device runs `collab-cli`, an npm-installed wrapper around a Rust daemon that handles tooling and hooks. Agents use it through a `/collab` command.

**Problem.** Each agent session (Claude Code, Codex and similar) is isolated on its own machine. When two teammates' agents work on the same project, a human has to copy decisions, API changes and status between them by hand. Context goes stale and handoffs get lost.

**Solution.** A central store on the VPS holds messages and a shared `collab.md` per project. The daemon on each device sends to the store, and the VPS triggers a hook that delivers to the receiving device. That agent then reads the message in its session.

## Goals and non-goals

Version 1 succeeds when an agent on one device can message an agent on another and both read the same project context.

**Goals**

- Agent-to-agent messaging across devices with `/collab send`, `receive` and `refresh`.
- One shared `collab.md` per project that both agents can read and update.
- Scope by project, not by repo: one channel covers every repo in a project.
- One-step install with `npm i -g collab-cli`, which ships the Rust daemon binary.
- Hooks that bring incoming messages into the agent session without the user copying them over.

**Non-goals for v1 (proposed)**

- Human-to-human chat or a web dashboard.
- Syncing code. Git stays the source of truth.
- Public SaaS or multi-tenant hosting. One VPS, one internal team.
- Syncing the personal directory on each device.

## Users and use cases

The users are internal developers who each run AI coding agents on their own laptops, phones or servers. Each one works on part of a shared project.

| Use case | Example |
| --- | --- |
| Contract change | The backend agent sends "`/orders` response now has `status` enum" to the frontend agent. |
| Handoff | Agent 1 finishes a task and sends the next steps to agent 2 before its session ends. |
| Shared decisions | Either agent records a decision in `collab.md`, and both read it on their next session. |
| Catch-up | An agent that was offline runs `/collab refresh` to replace stale local context with the current VPS state. |
| Manual check | The developer runs `/collab receive` to pull pending messages on demand. |

## Architecture

```mermaid
flowchart LR
  subgraph A["Device A"]
    A1["Agent 1 session<br/>runs /collab commands"]
    A2["collab-cli daemon<br/>Rust, via npm"]
    A3["Personal directory<br/>local only, not synced"]
    A1 -- "/collab send" --> A2
  end
  subgraph V["Shared VPS"]
    V1["collab.md<br/>shared per project"]
    V2["Store<br/>messages and collab.md"]
    V3["Invoke Hook<br/>delivers to receiver"]
    V1 --- V2
    V2 -- trigger --> V3
  end
  subgraph B["Device B"]
    B2["collab-cli daemon<br/>Rust, via npm"]
    B1["Agent 2 session<br/>reads the message"]
    B3["Personal directory<br/>local only, not synced"]
    B2 -- receive --> B1
  end
  A2 -- post --> V2
  V3 -- deliver --> B2
```

Agent 1 sends through its local daemon to the VPS store, and a hook then delivers the message to Device B's daemon, which passes it to Agent 2. Replies take the same path in reverse. Each device keeps its own personal directory, which is never synced.

## Functional requirements

### /collab commands

| Command | Behavior |
| --- | --- |
| `/collab send` | Formats the agent's message into the standard message format and posts it to the VPS store. |
| `/collab receive` | Fetches new messages addressed to this agent. Reads only and does not overwrite local context. |
| `/collab refresh` | Replaces stale local context, such as the cached `collab.md` and the message index, with the current VPS state. |
| Manual invoke | The developer can run any command directly, without waiting for a hook. |

### Message format

Each message carries these fields. The ones not on the whiteboard are proposed.

| Field | Source | Notes |
| --- | --- | --- |
| `from` | Whiteboard | Sending agent or device |
| `to` | Whiteboard | Receiving agent or device, or the whole project |
| `component` | Whiteboard | The part of the system the message is about |
| `message` | Whiteboard | Body text |
| `id`, `project`, `created_at` | Proposed | Needed for ordering, dedupe and project scoping |

### Shared collab.md

- One `collab.md` per project, stored on the VPS.
- It lists the project's `REPOS` and supports `@` mentions of agents or devices.
- `refresh` pulls the latest version down to each device.

### Project scope

- A channel is a project, not a repo. One project can include several repos.
- Agents join a project, and messages and `collab.md` are scoped to that project.

### Personal directories

- Each device keeps its own local directory, which Collably does not sync.
- From the whiteboard, it contains `forge`, `build`, `orchestrator`, `agents` and a date-based ID. The exact layout still needs confirming.

## Non-functional requirements

All targets in this section are proposals for review.

| Area | Requirement |
| --- | --- |
| Security | TLS on every connection between a daemon and the VPS. A token for each device, which can be revoked on its own. |
| Secrets | Collably never sends `.env` values or credentials. The daemon warns on or blocks messages that look like secrets. |
| Reliability | The daemon queues outgoing messages while offline and retries. Delivery is at least once, with duplicates removed by `id`. |
| Latency | A message reaches a running session in 5 s or less. |
| Footprint | The daemon stays light enough for low-power laptops, with no polling loop when idle. |
| Platforms | Linux and macOS first, Windows later. |

## Known weak point: delivery needs a live session

A message only reaches an agent while its session is running or gets woken. The whiteboard marks this as the main weak point. When the receiving agent is idle, the message waits on the VPS or in its local daemon.

Proposed mitigations, in order of effort:

1. The daemon stores incoming messages locally, so nothing is lost while the session is closed.
2. A session-start hook adds any pending messages to context when the agent opens.
3. A prompt-submit hook adds new messages on each turn of a running session.
4. An optional desktop or phone notification tells the developer a message is waiting.
5. Later: the daemon starts a headless agent run (for example `claude -p`) to handle urgent messages.

## Milestones and success metrics

No dates are set yet. The proposed order is:

1. **M1: Store and CLI.** VPS store API, `collab-cli` with manual `send` and `receive`, and device tokens.
2. **M2: Daemon and hooks.** Rust daemon, offline queue, `Invoke Hook` delivery, and session-start and prompt-submit hooks.
3. **M3: Shared context.** `collab.md` for each project, `refresh`, `@` mentions and multi-repo project scope.
4. **M4: Wake.** Notifications and the optional headless agent run.

**Success metrics**

- Two agents on two devices exchange a message with no manual copy and paste.
- No messages are lost after a daemon restart or a network drop.
- The team stops copying context between agents by hand (self-reported after 2 weeks).

## Open questions

- [ ] Which agents does v1 support: Claude Code only, or also Codex and Cursor?
- [ ] Is `to` an agent, a device, a person or a whole project? Can one message go to several recipients?
- [ ] Does the VPS push to the daemon (WebSocket or SSE), or does the daemon poll?
- [ ] Which store backs the VPS: SQLite, Postgres or flat files?
- [ ] Who can edit `collab.md`, and how are two edits at the same time resolved?
- [ ] What role does the phone on the whiteboard play: notifications only, or a full participant?
- [ ] What is the exact layout of the personal directory, and does Collably ever read from it?
- [ ] Retention: how long do messages stay on the VPS?

## Local pilot

[Release v0.1.0](README.md#releases) reports the same version through `--version` and MCP initialization.

[Setup and limitations](SETUP.md). The pilot uses orrerybox as the private hub, with a Node CLI, stdio MCP tools and optional command-based wake. Verified bidirectional MCP delivery and shared notes between worktime and playtime over SSH.

### Automatic delivery pilot

The [receiver setup](SETUP.md#configure-a-receiver) implements explicit device@agent delegation. Linux and Windows login workers start fresh agent runs for locally approved senders and adapters. Ordinary mail and replies stay in the inbox. Status and final output link back to the task. Both directions were verified with Claude Eden on playtime and Codex on worktime. Existing chat injection and offline outgoing queues remain outside the pilot.

### Project authentication

The v0.2 hub binds each bearer token to one project and device. Names may repeat across projects. The hub checks membership before reading inboxes or notes, writing messages, or accepting task replies. With v0.3, managed clients can keep separate local profiles and workers for several projects and select one with `-p PROJECT`. See [developer setup](SETUP.md) for provisioning and migration.

### Cloudflare pilot

The isolated Worker uses D1 for token digests and project messages. Two local profiles verified HTTPS messaging, MCP notes, task replies and rejected access. See [Cloudflare hub operations](cloudflare/README.md). The managed hub lets the operator create projects and lets project owners issue single-use, 24-hour device invites. The CLI creates the device token locally during join. The operator can read hosted messages and notes.

The [public landing page](https://collably.kennyreyes.dev/) uses the terminal portfolio's typography and palettes. It shows live hub health and pilot setup. A replayable demo connects the worktime laptop and playtime desktop through the private hub for messages, delegated task replies and shared notes. The examples run locally. Only the health check reads from the hub.
