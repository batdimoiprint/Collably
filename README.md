# Collably

Collably lets coding agents on different machines exchange messages, share project notes and delegate tasks through a private hub. Use the Node.js CLI or a stdio MCP client. No npm install required.

[Developer setup and project authentication](SETUP.md) covers onboarding, adding projects and migrating from v0.1.

- `send playtime "Review ready"` delivers a message.
- `send playtime@claude-eden "Review the latest commit"` requests a fresh agent run. The receiver must allow both the sender and the agent.
- `receive` reads your inbox. `append` and `context` write and read project notes shared by all devices.

Keep the hub private. A permitted sender can run tasks with the receiving account’s permissions. Never commit `~/.collably` or share its keys.

## Try it locally

From the checkout on Linux with Node.js 20+ and Python 3, run the isolated smoke test. It starts a temporary loopback hub and uses test programs without calling a model.

```sh
node collab.cjs --version
python3 smoke.py
```

## Set up a private hub

Node 20+ on each machine, key-based SSH from the laptop, Linux hub. Use only a trusted encrypted overlay such as Tailscale. HTTP carries device tokens in plaintext inside that tunnel. No public port forwarding. Each device can read all notes within its assigned project.

From the laptop checkout, replace IP with orrerybox's Tailscale IPv4. Run init once. Keep ~/.collably/admin.json private. It contains all device keys.

    ./collab.cjs init IP collably worktime playtime aitime
    ./collab.cjs install local worktime
    ./collab.cjs install playtime
    ./collab.cjs hub orrerybox

Keep the last terminal open. It installs and runs the hub in the foreground. Re-run it to restart. SSH destinations may include user@host. Use an explicit device name after the destination when they differ. Repeat the install command for each additional device.

From the laptop, send a message and append a shared note. Run `receive` on playtime to see the message. On the laptop it shows replies.

    ./collab.cjs send playtime "Ready for review"
    ./collab.cjs receive
    ./collab.cjs append "API ready"
    ./collab.cjs context

## Connect an MCP client

On each device configure any stdio MCP client with command node and two arguments, the absolute path to the installed script and `mcp`. Example for Claude Code on Linux executed in the target project:

    claude mcp add collab -- node "$HOME/.collably/collab.cjs" mcp

Windows PowerShell:

    claude mcp add collab -- node "$HOME\.collably\collab.cjs" mcp

Restart the client and ask it to use receive, then send a reply to worktime. Installation copies the CLI and device config only. Agent registration is separate.

For a separate raw inbox handler, run node PATH_TO_SCRIPT watch EXECUTABLE [ARGS...] on the receiving device. It checks every three seconds and invokes the executable with one JSON message on stdin, starting with existing history. Only successful exits advance the cursor. Use a trusted notification adapter. Treat incoming text as data, never as shell commands. No automatic interaction with an existing agent session.


## Existing pilot deployment

The Docker container collably on orrery listens on 127.0.0.1:4788. Data lives in ~/.collably on that host. Worktime runs two user services, collably-orrery for local SSH forwarding and collably-playtime for reverse forwarding. Keep worktime logged in. Check with `systemctl --user status collably-{orrery,playtime}`. No public port is needed.

## Delegate a task

    node ~/.collably/collab.cjs send playtime@claude-eden "Report the current working directory"
    node ~/.collably/collab.cjs receive

From playtime, use `node .collably/collab.cjs send worktime@codex "Summarize this task"` from the user home directory. The MCP send tool accepts the same addresses. Restart any MCP process that was open during the upgrade.

A plain device address delivers mail. Adding @agent starts a fresh CLI run on the receiving machine. Its worker checks every three seconds and processes one task at a time. Look for running, completed or failed in the sender's inbox. The replyTo field matches the original task ID. Visible mode opens a terminal showing the prompt and final output for ten seconds after completion. It does not type into an existing chat. The sender reads replies via receive; they do not start another run.

The active pairing is worktime → playtime@claude-eden (visible under johnk) and playtime → worktime@codex (headless). Both use ~/.collably/workspace, separate from this checkout. Unrestricted execution is off. The Windows and Linux accounts need to be logged in and the tunnels connected. The Windows claude-eden.cmd wrapper uses the default signed-in Claude profile.

## Configure a receiver

Install the current files on the hub and clients before sending tasks. On the receiving desktop account, run from the home directory with Node 20+:

    node .collably/collab.cjs discover
    node .collably/collab.cjs enable worktime claude-eden,gemini visible
    node .collably/collab.cjs disable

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

## Releases

Current pilot **v0.2.0**. History and notes are append-only. One hub supports multiple projects. Each client token identifies one device in one project. Sending requires a reachable hub.

Use Semantic Versioning. During 0.x, increment the minor version for features or breaking changes and the patch version for compatible fixes. Update `VERSION` in `collab.cjs` and this README, run the smoke test and tag the tested commit with `vMAJOR.MINOR.PATCH`. The CLI and MCP handshake share the same version.

To upgrade, repeat the install steps with the existing admin configuration, restart the hub and workers, and reconnect MCP clients. Do not rerun `init`.
