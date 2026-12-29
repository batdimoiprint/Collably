<div align="center">

<img src="https://raw.githubusercontent.com/batdimoiprint/Collably/main/cloudflare/public/collably.svg" width="72" alt="Collably logo">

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

![Agents on two machines connect through the Collably hub, which checks the token and project and stores messages and notes](https://raw.githubusercontent.com/batdimoiprint/Collably/main/docs/diagrams/how-it-works.png?v=0.4.2)
<!-- Source: docs/diagrams/how-it-works.mmd -->

The hub stores messages and notes. Source files and chat histories stay on each machine unless someone explicitly shares them. Sending requires a reachable hub.

### Project isolation

Each token identifies one device in one project. The hub checks it on every request.

![A device token for one project reaches only that project; any other project is rejected with 403](https://raw.githubusercontent.com/batdimoiprint/Collably/main/docs/diagrams/project-isolation.png?v=0.4.2)
<!-- Source: docs/diagrams/project-isolation.mmd -->

| A developer invited to `your-project` | Access |
| --- | --- |
| Shared `your-project` notes, including earlier ones | Yes |
| Their own `your-project` inbox | Yes |
| Another device's inbox | No |
| Notes, inboxes or devices in other projects | No |
| Running agents on your machine | Only if you [enable a receiver](SETUP.md#configure-a-receiver) that trusts their device |
| Your source code | Not through messages or notes. Grant repository access separately |

### Device-only relay preview

A relay project stores nothing on a server. Each device keeps its own keys, inbox, notes, signed member list and outbox. The relay only forwards end-to-end encrypted envelopes between devices that are connected at the same time, and keeps a list of connected public keys in memory.

![Owner and teammate devices keep keys, inbox, notes, signed members and outbox locally; the relay only forwards encrypted envelopes](https://raw.githubusercontent.com/batdimoiprint/Collably/main/docs/diagrams/relay-preview.png?v=0.4.2)
<!-- Source: docs/diagrams/relay-preview.mmd -->

| Who | Sees |
| --- | --- |
| Member devices | Messages addressed to them, shared notes, the signed member list |
| Relay operator | Device public keys, connection times, envelope sizes and who is online. Never message, note or task text |
| Model providers | Whatever an agent on a member device sends them, as a separate data path |

Joining needs the owner online with `collab connect`. Invites work once and expire. A task arrives as a proposal and runs only after `collab approve TASK_ID`. See [Device-only relay preview](SETUP.md#device-only-relay-preview) for setup and limitations.

## Invite a developer to one project

In this example, you own `your-project` as `lead` and your teammate joins as `dev`. If the project has yet to be created, see [Project admin](SETUP.md#project-admin).

![Owner creates a one-time invite, shares it privately, the developer joins and sends a first message](https://raw.githubusercontent.com/batdimoiprint/Collably/main/docs/diagrams/invite.png?v=0.4.2)
<!-- Source: docs/diagrams/invite.mmd -->

**Owner.** Create an invite and share it privately.

```sh
collab invite dev -p your-project
```

**Developer.** Install Node.js 20 or newer, then install Collably. Paste the invite at the `collab join` prompt. The profile is stored locally and needs only an HTTPS connection to the hub.

```sh
npm install -g collably
collab join
collab send lead "Setup complete" -p your-project
```

**Owner.** Read the message and reply.

```sh
collab receive -p your-project
collab send dev "Welcome" -p your-project
```

The developer runs `collab receive -p your-project` to see the reply. To cancel an unused invite, run `collab cancel dev -p your-project`. To revoke access after joining, run `collab remove dev -p your-project`.

## Delegate a task

A plain address only delivers mail. Adding `@agent` asks the receiver to start a new agent run. The receiver must allow both the sender and the agent.

![A task sent to dev@claude is checked by the worker on dev and runs only for trusted senders and enabled agents](https://raw.githubusercontent.com/batdimoiprint/Collably/main/docs/diagrams/delegate.png?v=0.4.2)
<!-- Source: docs/diagrams/delegate.mmd -->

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

Current release **v0.4.2**. v0.4.0 added the device-only relay preview, v0.4.1 shows the diagrams as images on npm and v0.4.2 uses a neutral example project name. History and notes are append-only. One hub supports multiple projects. Each client token identifies one device in one project. Sending requires a reachable hub.

Use Semantic Versioning. During 0.x, increment the minor version for features or breaking changes and the patch version for compatible fixes. Update `package.json`, `VERSION` in `collab.cjs` and this README, run the smoke test and tag the tested commit with `vMAJOR.MINOR.PATCH`. The CLI and MCP handshake share the same version.
