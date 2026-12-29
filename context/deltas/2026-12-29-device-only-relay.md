# Device-only relay preview

This delta updates PRD sections for architecture, onboarding, shared context, and task delivery. It introduces a second transport while the existing live projects continue using their current profiles.

## Experience

- The owner initializes a local project and creates a single-use, expiring invite. The developer installs the CLI, runs `collab join`, and pastes the invite. The owner must be online when the developer joins.
- Each device stores its own inbox, outbox, project notes, keys, and membership state. An opt-in foreground session connects devices to the relay. Messages wait locally until an authorized recipient acknowledges receipt.
- Tasks arrive as proposals. They require an explicit action on the receiving machine before any agent executes.

## Architecture

- One WebSocket relay keeps an in-memory mapping from authenticated device public keys to connected sockets. It forwards bounded encrypted envelopes and has no database or durable content queue. Use WSS on a public HTTPS host. The pilot permits WS on loopback.
- Clients use an established cryptography library for signed identities and authenticated encryption. An invite pins the owner identity. The owner enforces single use and signs the membership roster. Content is encrypted for each intended device, so removing a device excludes it from future sends once the updated roster is applied.
- The relay can observe connection and routing metadata, timing, size and availability. Members retain local copies. Any model provider used by a participant is a separate data path.
- The website and architecture explain the current hosted version and the device-only preview accurately. Preview verification uses a local relay while a rollout host is undecided.

## Acceptance

- Two clean profiles join a project through a live loopback relay, exchange a message and share a note. An unused invite expires, a consumed invite cannot be reused, and profile state stays private.
- A message queues locally while its target is offline, survives a relay restart, and is delivered when both clients reconnect. The relay persists no content.
- A task remains inert until a receiver explicitly approves it. A revoked or unauthorized device cannot receive new content through the normal client flow.
- The existing CLI smoke test passes. The updated website and standalone diagram render and explain the verified flow in Playwright.
