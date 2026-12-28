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

## How it works

Each device connects to a private hub. The hub stores messages and shared notes. A receiver polls for delegated tasks every three seconds and runs them locally. Replies appear in the sender's inbox with a task ID and status. Source files and chat histories stay on the machines unless explicitly shared.

## Getting started

- [Join a project](SETUP.md#developer) with a device credential from your admin.
- [Provision a project](SETUP.md#project-admin) and install clients over SSH.
- [Enable optional task execution](SETUP.md#configure-a-receiver) for trusted senders.

## Releases

Current pilot **v0.2.0**. History and notes are append-only. One hub supports multiple projects. Each client token identifies one device in one project. Sending requires a reachable hub.

Use Semantic Versioning. During 0.x, increment the minor version for features or breaking changes and the patch version for compatible fixes. Update `VERSION` in `collab.cjs` and this README, run the smoke test and tag the tested commit with `vMAJOR.MINOR.PATCH`. The CLI and MCP handshake share the same version.
