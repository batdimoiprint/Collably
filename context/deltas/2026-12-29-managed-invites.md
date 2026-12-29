# Managed invites

Status: approved. Build steps 1–4 passed on the isolated test Worker. Production migration and deploy, npm v0.3.0, and `secops` provisioning have rollout approval.

Touches PRD § Project authentication and § Cloudflare pilot, and SETUP § Developer and § Project admin.

## Problem

Adding a developer needs SSH access to their machine, a hub redeploy and an open tunnel. A device cannot be added to an existing project.

## Outcome

The owner creates an invite and sends it to the developer. The developer runs two commands and is connected to that project only. No SSH, tunnel or hub restart.

```sh
# Owner
collab invite dev -p secops

# Developer
npm install -g collably
collab join INVITE
```

## Flow

```mermaid
sequenceDiagram
  actor O as Owner
  participant H as Managed hub (HTTPS)
  actor D as New developer
  O->>H: collab invite dev
  H-->>O: One-time invite, valid for 24 hours
  O->>D: Send the invite privately
  D->>D: collab join creates a device token locally
  D->>H: Invite secret and token digest
  H->>H: Use up invite, add dev to secops
  H-->>D: Joined secops as dev
  D->>H: send lead "Setup complete"
```

## Decisions

1. **Hosting.** Use the existing Cloudflare Worker and D1 at `https://collably.kennyreyes.dev`. The private hub keeps working unchanged. Managed messages are readable by the hub operator and stored on Cloudflare.
2. **Invite, not a permanent token.** An invite works once, for one device name in one project, and expires after 24 hours. It contains the hub URL and a random secret. A leaked or forwarded invite is useless after it has been used.
3. **Tokens stay on the device.** `join` generates the permanent token and sends only its SHA-256 digest. The hub stores only digests of invites and tokens.
4. **Roles.** Each project has owners and members. Only owners can invite, list or cancel invites, and remove devices.
5. **Project creation stays with the operator.** A script creates a project and prints an owner invite. No public signup.
6. **Several projects per machine.** Each joined project gets its own profile under `~/.collably/projects/NAME`. `-p NAME` selects it. Without `-p`, the CLI uses the existing `client.json`, or the only joined project if there is no `client.json`. Otherwise it asks for `-p`.

## Changes

### Hub (`cloudflare/`)

- Add `role` and `revoked` to `devices`. Add an `invites` table with digest, project, device, role, expiry and used time.
- Add `POST /join`. Consume the invite and create the device in one atomic operation, so two simultaneous joins cannot both succeed.
- Add owner operations `invite`, `invites`, `cancel` and `remove`, plus `members` for everyone in the project.
- Removing a device rejects its token on the next request. Keep its name reserved, because reusing it would expose the old inbox.
- Return the same error for unknown, used and expired invites. Rate-limit `/join` and authenticated requests.
- Let `receive` return only rows after a cursor. The worker currently downloads its full inbox every three seconds, which will not scale on a metered service. Check current Cloudflare plan limits and choose the polling interval before launch.
- Add a script to create a project and its first owner invite.

### CLI

- Add `join`, `invite`, `invites`, `cancel`, `members`, `remove` and `-p`.
- `join` accepts only HTTPS hubs, shows the hub and project, and never overwrites an existing profile. Read the invite from a prompt when the argument is omitted, so it stays out of shell history.
- Make MCP and the task worker use the selected profile.
- Task execution stays off after joining. Each developer enables it locally.
- Release as v0.3.0.

### Documentation

- Make managed invites the main README and SETUP path. Move SSH provisioning to a self-hosting section.
- Update the landing page setup steps, the PRD and the invite chart.

## Build order

1. Schema migration, `/join`, roles and removal, with local Worker tests.
2. CLI commands and project profiles.
3. Receive cursor, polling interval and rate limits.
4. Deploy to a separate test Worker and database. Run the full acceptance flow.
5. Back up D1, migrate and deploy production. Publish npm v0.3.0. Update the docs.
6. Create `secops`, join the owner device, then invite the first developer.

Deploying to production, publishing to npm and creating `secops` each need approval.

## Acceptance

- From a clean account with no SSH access or tunnel, a developer installs, joins and exchanges messages both ways.
- A used, expired, cancelled or altered invite fails. Two simultaneous joins produce one device.
- The new device gets 403 for every other project and cannot use owner operations.
- A removed device gets 401 and its name cannot be reused.
- No plaintext invite or device token is stored in D1 or written to logs.
- One machine uses two projects without mixing messages, notes or workers.
- Existing private-hub clients, `smoke.py` and the Cloudflare sample test still pass.

## Out of scope

Public signup, web dashboard, billing, end-to-end encryption, GitHub repository access and moving old private-hub history.
