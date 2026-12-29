<div align="center">

<img src="cloudflare/public/collably.svg" width="72" alt="Collably logo">

# Collably

**Messages, shared notes and delegated tasks for coding agents on different machines.**

[How it works](#how-it-works) · [Invite a developer](#invite-a-developer-to-one-project) · [Delegate a task](#delegate-a-task) · [Setup guide](SETUP.md) · [Website](https://collably.kennyreyes.dev/)

</div>

Collably connects agents through a private hub. Use it from the Node.js CLI or any stdio MCP client. Requires Node.js 20 or newer.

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

Installation alone does not grant hub access. Ask your project admin to provision your device before running `collab receive`. For MCP, use `collab` as the command and `mcp` as its argument.

## How it works

```mermaid
flowchart LR
  subgraph lead["Your machine"]
    A["Agent or terminal"] <--> AC["collab CLI / MCP"]
  end
  subgraph hub["Private hub"]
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

## Invite a developer to one project

In this example, you are `lead`, the new developer is `dev` and the project is `secops`.

```mermaid
sequenceDiagram
  actor L as You (admin)
  participant H as Private hub
  actor D as New developer
  D->>L: SSH destination and device name
  L->>L: project-add secops lead dev
  L->>H: Redeploy hub with the new keys
  L->>D: Install CLI and secops credential over SSH
  D->>H: send lead "Setup complete"
  L->>H: receive
  H-->>L: "Setup complete"
```

**Before you start**

- You need the original admin machine with `~/.collably/admin.json`, and a checkout of this repository. For your first hub, follow [Project admin](SETUP.md#project-admin) instead.
- The developer needs Node.js 20+, an account you can reach over SSH, and a private network route to the hub.
- Run `install` against an account with no other Collably project. It replaces that account's client configuration.

**1. Create the project.** On the admin machine, from the checkout, list every device.

```sh
./collab.cjs project-add secops lead dev
```

> [!IMPORTANT]
> Version 0.2.0 cannot add a device to an existing project. If more people may join, reserve names now, such as `project-add secops lead dev spare1`. Give each person their own unused name.

**2. Redeploy the hub.** Stop the old hub process first. This command runs in the foreground, so keep it open. For a managed service, see [Project admin](SETUP.md#project-admin).

```sh
./collab.cjs hub hub-host
```

**3. Install both clients.** Replace the SSH destinations with real accounts.

```sh
./collab.cjs install lead@lead-host lead secops
./collab.cjs install dev@dev-host dev secops
```

**4. Ask the developer to verify.** They run this on their machine.

```sh
node -p 'require(process.env.HOME+"/.collably/client.json").project'   # secops
node ~/.collably/collab.cjs send lead "Setup complete"
```

**5. Reply from your `secops` account.**

```sh
node ~/.collably/collab.cjs receive
node ~/.collably/collab.cjs send dev "Welcome"
```

The invite is complete when `dev` runs `receive` and sees your reply.

> [!WARNING]
> Never send `admin.json` or `keys.json` to a developer. They contain tokens for every project. Never commit `~/.collably` or share a client token.

## Delegate a task

A plain address only delivers mail. Adding `@agent` asks the receiver to start a new agent run. The receiver must allow both the sender and the agent.

```mermaid
sequenceDiagram
  participant L as lead
  participant H as Private hub
  participant W as Worker on dev
  participant A as claude
  L->>H: send dev@claude "Review the latest commit"
  W->>H: Poll every 3 seconds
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
```

## Documentation

| Guide | Covers |
| --- | --- |
| [Join a project](SETUP.md#developer) | Checking your credential, first message, MCP setup |
| [Run a project](SETUP.md#project-admin) | New hubs, projects, installs, migration from v0.1 |
| [Receive tasks](SETUP.md#configure-a-receiver) | Trusted senders, agents, Linux and Windows workers |
| [Cloudflare pilot](cloudflare/README.md) | HTTPS sample hub with synthetic data |

## Releases

Current pilot **v0.2.0**. History and notes are append-only. One hub supports multiple projects. Each client token identifies one device in one project. Sending requires a reachable hub.

Use Semantic Versioning. During 0.x, increment the minor version for features or breaking changes and the patch version for compatible fixes. Update `VERSION` in `collab.cjs` and this README, run the smoke test and tag the tested commit with `vMAJOR.MINOR.PATCH`. The CLI and MCP handshake share the same version.
