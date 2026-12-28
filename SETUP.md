# Connect a developer to Collably

Use Node.js 20+ and the same Collably version as the hub. No npm install is required. These instructions assume a Linux developer account, SSH access for installation and a private encrypted network between clients and the hub.

[Overview](README.md) · [Developer](#developer) · [Project admin](#project-admin) · [Optional receiver](#configure-a-receiver)

## Developer

Give the project admin your SSH destination, preferred device name and project name. The admin installs the CLI and one project-specific credential under `~/.collably`. Keep that directory private. Never put it in a repository or send its contents in chat.

Once installed, check your version and project without printing the token.

```sh
node ~/.collably/collab.cjs --version
node -p 'require(process.env.HOME+"/.collably/client.json").project'
node ~/.collably/collab.cjs receive
```

For the example below, your device is `dev` and your teammate is `lead`. Replace the names with the ones your admin assigned.

```sh
node ~/.collably/collab.cjs send lead "Setup complete"
node ~/.collably/collab.cjs context
```

Ask your teammate to reply to `dev`, then run `receive` again. A successful reply verifies both directions. All devices in this project share notes. Each device sees only its own inbox.

For Claude Code, run this from your project directory and restart Claude Code.

```sh
claude mcp add collab -- node "$HOME/.collably/collab.cjs" mcp
```

Agent execution is optional. Review [receiver permissions](#configure-a-receiver) before enabling it. Keep separate OS accounts for projects with different worker trust policies. One default installation holds one active client configuration.

For other MCP clients, configure `node` with the absolute path to the installed `collab.cjs` and `mcp` as separate arguments. On Windows PowerShell, use `claude mcp add collab -- node "$HOME\.collably\collab.cjs" mcp`.

## Project admin

From a fresh administrator workstation, get the CLI first.

```sh
git clone https://github.com/batdimoiprint/Collably.git
cd Collably
./collab.cjs --version
```

**Existing project:** Assign an unused, preconfigured device name. Version 0.2.0 has no invite links or command to add a device to an existing project. Never share another user's token. Creating a separate project starts a separate history.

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

For an existing managed service, coordinate downtime and preserve its data directory. Back up the original admin and hub files privately. A v0.1 admin configuration supplies the original project name and keys. Existing clients keep their tokens. A flat v0.1 hub key file alone cannot identify the project. Redeploy from the admin machine before running the new server.

A 401 response indicates missing or invalid credentials. A 403 indicates a project mismatch. Check the selected project and redeploy the correct client. Editing the project name alone cannot grant access.

## Configure a receiver

Install the current files on the hub and clients before sending tasks. On the receiving desktop account, run from the home directory with Node 20+:

    node .collably/collab.cjs discover
    node .collably/collab.cjs enable lead claude headless /path/to/project

Replace the path with an existing directory. Use an installed, signed-in agent from the discovery output. From the lead device, send a test task with `node ~/.collably/collab.cjs send dev@claude "Report the working directory"`. Run `receive` on the lead device to check status and output.

To stop the receiver later, run `node ~/.collably/collab.cjs disable`.

Enable replaces the local policy and registers a systemd user service or Windows Task Scheduler logon task. Specify an existing project directory after visible or headless to set the working directory. Only enable trusted senders. They can request actions with your agent's local permissions and receive its final output. The working directory is not a sandbox. Discovery lists candidates and does not check authentication.

For an SSH account that differs from the Windows desktop account, first run `./collab.cjs install playtime`, then run this from the checkout with admin SSH access while the desktop user is logged in:

    ssh playtime 'powershell -NoProfile -Command "& ([scriptblock]::Create([Console]::In.ReadToEnd())) johnk worktime claude-eden visible"' < windows-worker.ps1

For custom adapters, edit ~/.collably/worker.json and run `node .collably/collab.cjs enable` without arguments. Example:

    {
      "senders": ["worktime"],
      "mode": "headless",
      "cwd": "/home/user/project",
      "agents": {
        "review": {"provider":"custom","executable":"/opt/bin/review","args":["--brief"]}
      }
    }

Custom programs receive text on stdin and return the final response on stdout. Built-in providers are claude, codex and gemini. Each supports a local unrestricted boolean (default false) and timeoutMs (default 600000, maximum 3600000). An agent that requires interactive approval may fail in batch mode. Job files remain in ~/.collably/jobs. Interrupted runs are reported as failed after restart to avoid replaying side effects. Check the machine before resending. Do not delete job history while tasks remain on the hub.

## Existing pilot example

The Docker container collably on orrery listens on 127.0.0.1:4788. Data lives in ~/.collably on that host. Worktime runs two user services, collably-orrery for local SSH forwarding and collably-playtime for reverse forwarding. Keep worktime logged in. Check with `systemctl --user status collably-{orrery,playtime}`. No public port is needed.

## Delegate a task

    node ~/.collably/collab.cjs send playtime@claude-eden "Report the current working directory"
    node ~/.collably/collab.cjs receive

From playtime, use `node .collably/collab.cjs send worktime@codex "Summarize this task"` from the user home directory. The MCP send tool accepts the same addresses. Restart any MCP process that was open during the upgrade.

A plain device address delivers mail. Adding @agent starts a fresh CLI run on the receiving machine. Its worker checks every three seconds and processes one task at a time. Look for running, completed or failed in the sender's inbox. The replyTo field matches the original task ID. Visible mode opens a terminal showing the prompt and final output for ten seconds after completion. It does not type into an existing chat. The sender reads replies via receive; they do not start another run.

The active pairing is worktime → playtime@claude-eden (visible under johnk) and playtime → worktime@codex (headless). Both use ~/.collably/workspace, separate from this checkout. Unrestricted execution is off. The Windows and Linux accounts need to be logged in and the tunnels connected. The Windows claude-eden.cmd wrapper uses the default signed-in Claude profile.

## Inbox automation

For a separate raw inbox handler, run node PATH_TO_SCRIPT watch EXECUTABLE [ARGS...] on the receiving device. It checks every three seconds and invokes the executable with one JSON message on stdin, starting with existing history. Only successful exits advance the cursor. Use a trusted notification adapter. Treat incoming text as data, never as shell commands. No automatic interaction with an existing agent session.
