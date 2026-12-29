# Connect a developer to Collably

Use Node.js 20 or newer. For a managed project, ask your project owner for an invite. For a private hub, see [Self-hosting](#self-hosting).

[Overview](README.md) · [Developer](#developer) · [Project admin](#project-admin) · [Self-hosting](#self-hosting) · [Optional receiver](#configure-a-receiver) · [Device-only relay preview](#device-only-relay-preview)

## Developer

Install the CLI and paste your one-time invite at the prompt.

```sh
npm install -g collably
collab join
```

The invite expires after 24 hours. Keep the credential under `~/.collably/projects/PROJECT` private. You'll need a fresh invite if the owner cancels it before you join.

For the example below, your device is `dev` and your teammate is `lead`. Replace the names with the ones your owner assigned.

```sh
collab members -p your-project
collab send lead "Setup complete" -p your-project
collab receive -p your-project
collab context -p your-project
```

Ask your teammate to reply to `dev`. All devices in the project share notes. Each device sees its own inbox.

For Claude Code, run this from your project directory and restart Claude Code.

```sh
claude mcp add collab -- collab mcp -p your-project
```

For other MCP clients, set the command to `collab` and the separate arguments to `mcp`, `-p`, and your project name. [Receiver setup](#configure-a-receiver) is optional.

## Project admin

The hosted hub operator creates the project and issues the first owner invite. From the checkout with Wrangler authenticated to the hub's Cloudflare account:

```sh
cd cloudflare
node create-project.mjs https://collably.kennyreyes.dev your-project lead
```

Use `collab join` to redeem the owner invite. Issue a separate invite per device, then share it privately with its recipient.

```sh
collab invite dev -p your-project
collab invites -p your-project
collab members -p your-project
```

Run `collab cancel dev -p your-project` to cancel an unused invite, or `collab remove dev -p your-project` to revoke an active device. Revoked names stay reserved to protect their prior inboxes. The Cloudflare operator can read hosted messages and notes.

## Self-hosting

Use SSH for provisioning and a private encrypted network between the clients and hub. An installed client runs as `node ~/.collably/collab.cjs`. Configure MCP with that script's absolute path followed by `mcp`. The npm CLI can also use the same local client configuration.

From a fresh administrator workstation, get the CLI first.

```sh
git clone https://github.com/batdimoiprint/Collably.git
cd Collably
./collab.cjs --version
```

**Existing private project:** Assign an unused, preconfigured device name. Never share another user's token. Creating a separate project starts a separate history.

Keep `admin.json` and hub `keys.json` on trusted machines. Both contain credentials for multiple devices. Use SSH hosts with Node.js on the noninteractive PATH. Never expose port 4788 publicly. Bearer tokens travel over HTTP, so use an encrypted private network such as Tailscale.

For a **new hub**, run once from the checkout, substituting the hub's private IPv4 address.

```sh
./collab.cjs init 100.100.100.10 partner lead dev
```

For an **existing hub**, add a new project from the original admin machine instead. Include every device for that project. Skip this command if the project and devices already exist.

```sh
./collab.cjs project-add partner lead dev
```

Install each client into a dedicated account. Replace SSH destinations with actual hosts. The final argument selects the project. Omitting it selects the original project.

```sh
./collab.cjs install lead@lead-host lead partner
./collab.cjs install dev@dev-host dev partner
```

Stop the old hub process before redeploying from the original admin machine. This foreground command installs the updated server and project keys, then starts listening. Keep it running.

```sh
./collab.cjs hub hub-host
```

For an existing private hub, coordinate downtime and preserve its data directory. Back up the original admin and hub files privately. A v0.1 admin configuration supplies the original project name and keys. Existing clients keep their tokens. A flat v0.1 hub key file alone cannot identify the project. Redeploy from the admin machine before running the new server.

A 401 response indicates missing or invalid credentials. A 403 indicates a project mismatch. Check the selected project and redeploy the correct client. Editing the project name alone cannot grant access.

## Configure a receiver

For a managed project such as `your-project`, run these commands on the receiving device. Replace the path with an existing directory and use an installed, signed-in agent.

```sh
collab discover
collab enable lead claude headless /path/to/project -p your-project
collab disable -p your-project
```

Run `disable` when you want to stop the receiver. For a private hub, install the current files on the hub and clients before sending tasks. On the receiving desktop account, run from the home directory with Node 20+:

    node .collably/collab.cjs discover
    node .collably/collab.cjs enable lead claude headless /path/to/project

Replace the path with an existing directory. Use an installed, signed-in agent from the discovery output. From the lead device, send a test task with `node ~/.collably/collab.cjs send dev@claude "Report the working directory"`. Run `receive` on the lead device to check status and output.

To stop the receiver later, run `node ~/.collably/collab.cjs disable`.

Enable replaces the local policy and registers a systemd user service or Windows Task Scheduler logon task. Specify an existing project directory after visible or headless to set the working directory. Only enable trusted senders. They can request actions with your agent's local permissions and receive its final output. The working directory is not a sandbox. Discovery lists candidates and does not check authentication.

For an SSH account that differs from the Windows desktop account, first run `./collab.cjs install desktop`, then run this from the checkout with admin SSH access while the desktop user is logged in:

    ssh desktop 'powershell -NoProfile -Command "& ([scriptblock]::Create([Console]::In.ReadToEnd())) WINDOWS_USER laptop claude visible"' < windows-worker.ps1

For custom adapters, edit ~/.collably/worker.json and run `node .collably/collab.cjs enable` without arguments. Example:

    {
      "senders": ["laptop"],
      "mode": "headless",
      "cwd": "/home/user/project",
      "agents": {
        "review": {"provider":"custom","executable":"/opt/bin/review","args":["--brief"]}
      }
    }

Custom programs receive text on stdin and return the final response on stdout. Built-in providers are claude, codex and gemini. Each supports a local unrestricted boolean (default false) and timeoutMs (default 600000, maximum 3600000). An agent that requires interactive approval may fail in batch mode. Job files remain in ~/.collably/jobs. Interrupted runs are reported as failed after restart to avoid replaying side effects. Check the machine before resending. Do not delete job history while tasks remain on the hub.

## Delegate a task

    node ~/.collably/collab.cjs send desktop@claude "Report the current working directory"
    node ~/.collably/collab.cjs receive

From the desktop, use `node .collably/collab.cjs send laptop@codex "Summarize this task"` from the user home directory. The MCP send tool accepts the same addresses. Restart any MCP process that was open during the upgrade.

A plain device address delivers mail. Adding @agent starts a fresh CLI run on the receiving machine. The worker processes one task at a time. Managed HTTPS workers check for new rows every ten seconds. Private HTTP workers check every three seconds. Look for running, completed or failed in the sender's inbox. The replyTo field matches the original task ID. Visible mode opens a terminal showing the prompt and final output for ten seconds after completion. It does not type into an existing chat. The sender reads replies via receive; they do not start another run.

## Inbox automation

For a separate raw inbox handler, run node PATH_TO_SCRIPT watch EXECUTABLE [ARGS...] on the receiving device. It uses the hub polling interval and invokes the executable with one JSON message on stdin, starting with existing history. Only successful exits advance the cursor. Use a trusted notification adapter. Treat incoming text as data, never as shell commands. No automatic interaction with an existing agent session.

## Device-only relay preview

A relay project keeps messages, notes and tasks on member devices. A small WebSocket relay forwards encrypted envelopes between devices that are connected at the same time. It has no database and writes no files. It can still see which device keys connect, when, envelope sizes and who is online. Hosted and self-hosted hub projects are unaffected.

**Relay.** Run it on loopback for a trial. A public relay must sit behind an HTTPS reverse proxy so clients use a `wss://` URL; clients refuse `ws://` anywhere except loopback.

```sh
collab relay            # ws://127.0.0.1:4790
collab relay 4790 0.0.0.0   # behind your HTTPS proxy only
```

**Owner.** Create the project, create an invite and stay connected while the developer joins. `--ttl SECONDS` shortens the default 24-hour expiry.

```sh
collab create demo lead wss://relay.example.com
collab invite dev -p demo
collab connect -p demo
```

**Developer.** Paste the `collab1r.` invite at the prompt, then keep a session open to receive messages.

```sh
npm install -g collably
collab join
collab connect -p demo
```

`send`, `receive`, `append`, `context`, `watch` and `mcp` work as usual. `send` reports `delivered: false` when the recipient is offline; the envelope stays in the local outbox and is retried while `collab connect` runs. `collab members`, `invites`, `cancel` and `remove` manage the project. Only the owner can invite or remove devices. The owner signs the member list, and removed devices receive no new content.

**Tasks.** `send dev@codex "..."` arrives as a proposal. Nothing runs until the receiver reviews it and runs one of:

```sh
collab approve TASK_ID -p demo
collab reject TASK_ID -p demo
```

Approval runs the agent from `worker.json` if present, otherwise the discovered agent of that name, in the current directory. The status and output return to the sender. `collab worker` and `enable` refuse relay projects.

Limitations of the preview: delivery needs both devices connected at the same time, the owner must be online for joins, the relay host is not chosen yet, and a lost device key cannot be recovered. Run `python3 relay_test.py` to check the flow on loopback.
