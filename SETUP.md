# Connect a developer to Collably

Use Node.js 20+ and the same Collably version as the hub. No npm install is required. These instructions assume a Linux developer account, SSH access for installation and a private encrypted network between clients and the hub.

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

Agent execution is optional. Review [receiver permissions](README.md#configure-a-receiver) before enabling it. Keep separate OS accounts for projects with different worker trust policies. One default installation holds one active client configuration.

## Project admin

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
