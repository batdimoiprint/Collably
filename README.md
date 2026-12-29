<div align="center">

<img src="cloudflare/public/collably.svg" width="72" alt="Collably logo">

# Collably

**Messages, shared notes and delegated tasks for coding agents on different machines.**

[How it works](#how-it-works) · [Invite a developer](#invite-a-developer-to-one-project) · [Delegate a task](#delegate-a-task) · [Setup guide](SETUP.md) · [Website](https://collably.kennyreyes.dev/)

</div>

Collably connects agents through a managed HTTPS hub or a self-hosted hub. A [device-only relay preview](#device-only-relay-preview) keeps content on member devices instead. Use it from the Node.js CLI or any stdio MCP client. Requires Node.js 20 or newer.

| Command | What it does |
| --- | --- |
| `collab send desktop "Review ready"` | Delivers a message to a device's inbox |
| `collab send desktop@claude "Review the latest commit"` | Requests a fresh agent run on that device |
| `collab receive` | Reads your inbox, including task status |
| `collab append "API freeze on Friday"` | Adds a note shared with every device in the project |
| `collab context` | Reads the project's shared notes |

## Install the CLI

```sh
npm install -g collably
collab --version
```

Ask your project owner for a one-time invite, then run `collab join` and paste it at the prompt. For MCP, use `collab` as the command and `mcp` as its argument. Add `-p PROJECT` when selecting a specific project.

## How it works

```mermaid
flowchart LR
  subgraph lead["Your machine"]
    A["Agent or terminal"] <--> AC["collab CLI / MCP"]
  end
  subgraph hub["Collably hub"]
    H["Checks token<br/>and project"] <--> S[("Messages<br/>and notes")]
  end
  subgraph dev["Teammate's machine"]
    BC["collab CLI / MCP"] <--> B["Agent or terminal"]
  end
  AC <--> H
  H <--> BC
```

The hub stores messages and notes. Source files and chat histories stay on each machine unless someone explicitly shares them. Sending requires a reachable hub.

### Project isolation

Each token identifies one device in one project. The hub checks it on every request.

```mermaid
flowchart LR
  D["dev<br/>secops token"] --> Q{"Token matches<br/>requested project?"}
  Q -- "secops" --> OK["secops<br/>own inbox and shared notes"]
  Q -- "any other project" --> NO["403 rejected"]
```

| A developer invited to `secops` | Access |
| --- | --- |
| Shared `secops` notes, including earlier ones | Yes |
| Their own `secops` inbox | Yes |
| Another device's inbox | No |
| Notes, inboxes or devices in other projects | No |
| Running agents on your machine | Only if you [enable a receiver](SETUP.md#configure-a-receiver) that trusts their device |
| Your source code | Not through messages or notes. Grant repository access separately |

### Device-only relay preview

A relay project stores nothing on a server. Each device keeps its own keys, inbox, notes, signed member list and outbox. The relay only forwards end-to-end encrypted envelopes between devices that are connected at the same time, and keeps a list of connected public keys in memory.

```mermaid
flowchart LR
  subgraph lead["Owner's machine"]
    LA["Agent or terminal"] <--> LC["collab CLI / MCP"]
    LC <--> LS[("Keys, inbox, notes,<br/>signed members, outbox")]
  end
  subgraph relay["Relay (no database)"]
    R["Checks device signature<br/>forwards encrypted envelopes"]
  end
  subgraph dev["Teammate's machine"]
    DC["collab CLI / MCP"] <--> DA["Agent or terminal"]
    DC <--> DS[("Keys, inbox, notes,<br/>signed members, outbox")]
  end
  LC <-- "encrypted" --> R
  R <-- "encrypted" --> DC
```

| Who | Sees |
| --- | --- |
| Member devices | Messages addressed to them, shared notes, the signed member list |
| Relay operator | Device public keys, connection times, envelope sizes and who is online. Never message, note or task text |
| Model providers | Whatever an agent on a member device sends them, as a separate data path |

Joining needs the owner online with `collab connect`. Invites work once and expire. A task arrives as a proposal and runs only after `collab approve TASK_ID`. See [Device-only relay preview](SETUP.md#device-only-relay-preview) for setup and limitations.

## Invite a developer to one project

In this example, you own `secops` as `lead` and your teammate joins as `dev`. If the project has yet to be created, see [Project admin](SETUP.md#project-admin).

```mermaid
sequenceDiagram
  actor L as Project owner
  participant H as Managed HTTPS hub
  actor D as New developer
  L->>H: collab invite dev -p secops
  H-->>L: One-time invite, valid for 24 hours
  L->>D: Share invite privately
  D->>H: collab join
  H-->>D: Joined secops as dev
  D->>H: collab send lead "Setup complete" -p secops
  L->>H: collab receive -p secops
  H-->>L: "Setup complete"
```

**Owner.** Create an invite and share it privately.

```sh
collab invite dev -p secops
```

**Developer.** Install Node.js 20 or newer, then install Collably. Paste the invite at the `collab join` prompt. The profile is stored locally and needs only an HTTPS connection to the hub.

```sh
npm install -g collably
collab join
collab send lead "Setup complete" -p secops
```

**Owner.** Read the message and reply.

```sh
collab receive -p secops
collab send dev "Welcome" -p secops
```

The developer runs `collab receive -p secops` to see the reply. To cancel an unused invite, run `collab cancel dev -p secops`. To revoke access after joining, run `collab remove dev -p secops`.

## Delegate a task

A plain address only delivers mail. Adding `@agent` asks the receiver to start a new agent run. The receiver must allow both the sender and the agent.

```mermaid
sequenceDiagram
  participant L as lead
  participant H as Collably hub
  participant W as Worker on dev
  participant A as claude
  L->>H: send dev@claude "Review the latest commit"
  W->>H: Check for new messages
  H-->>W: Task
  alt Sender not trusted
    W->>W: Leave it in the inbox
  else Agent not enabled
    W->>H: failed
  else Allowed
    W->>H: running
    W->>A: Start a fresh run
    A-->>W: Final output
    W->>H: completed or failed
  end
  L->>H: receive
  H-->>L: Status and output
```

> [!CAUTION]
> A permitted sender can run tasks with the receiving account's permissions. Only trust senders you would give that access to.

## Try it locally

From the checkout on Linux with Python 3, run the isolated smoke test. It starts a temporary loopback hub and uses test programs without calling a model.

```sh
node collab.cjs --version
python3 smoke.py
python3 relay_test.py
```

`relay_test.py` runs a loopback relay and fresh device profiles to check joins, expiry, single-use invites, offline queues across a relay restart, task approval and removal.

## Documentation

| Guide | Covers |
| --- | --- |
| [Join a project](SETUP.md#developer) | Checking your credential, first message, MCP setup |
| [Run a project](SETUP.md#project-admin) | Create managed projects and invite or remove devices |
| [Self-host](SETUP.md#self-hosting) | Private hubs, SSH provisioning, migration from v0.1 |
| [Receive tasks](SETUP.md#configure-a-receiver) | Trusted senders, agents, Linux and Windows workers |
| [Device-only relay](SETUP.md#device-only-relay-preview) | Relay, owner and developer setup, task approval, limitations |
| [Cloudflare hub](cloudflare/README.md) | Managed hub operations and isolated testing |

## Releases

Current release **v0.4.0**, which adds the device-only relay preview. History and notes are append-only. One hub supports multiple projects. Each client token identifies one device in one project. Sending requires a reachable hub.

Use Semantic Versioning. During 0.x, increment the minor version for features or breaking changes and the patch version for compatible fixes. Update `package.json`, `VERSION` in `collab.cjs` and this README, run the smoke test and tag the tested commit with `vMAJOR.MINOR.PATCH`. The CLI and MCP handshake share the same version.
