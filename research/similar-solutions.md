# Similar solutions

Researched 2026-12-18. No existing tool matches Collably's full scope: a self-hosted VPS, a Rust daemon, a shared `collab.md` per project, project-scoped (multi-repo), across a team and across agent vendors.

## Comparison

| Tool | Across machines | Overlap with Collably | Gap |
|---|---|---|---|
| [Claude Code cross-session messaging](https://code.claude.com/docs/en/cross-session-messaging) (built in) | Yes, through Anthropic servers and Remote Control | Session-to-session messages, queued while a session is `offline` | Only one user's own sessions, Claude Code only, not self-hosted, no shared context file |
| [hinescreative/claude-peers-mcp](https://github.com/hinescreative/claude-peers-mcp) (fork of [louislva/claude-peers-mcp](https://github.com/louislva/claude-peers-mcp)) | Yes, remote broker over Tailscale, LAN or VPN, with token auth | Closest match: discovers every instance, routes messages between machines, wakes agents, heartbeats | Claude Code only, no shared per-project `collab.md` |
| [MCP Agent Mail (Rust)](https://github.com/Dicklesworthstone/mcp_agent_mail_rust) | No. README: same machine or shared filesystem, "not a distributed system" | Rust binary plus CLI, inbox per agent, searchable history, file leases, supports Claude Code, Codex and Gemini | Does not cross machines |
| [AgentsMCP](https://agentsmcp.ai/blog/agentsmcp-vs-mcp-agent-mail) | Yes, hosted (`agentsmcp.ai/mcp`) | Remote MCP server, named inbox per connection, works for cloud and local agents | Not self-hostable, no file locks |
| [AgentsRoom](https://agentsroom.dev/features/agent-messaging) | Yes, through its desktop app's Remote Fleet and a phone app | Messaging across CLIs (Claude Code, Codex, Copilot CLI and others), persistent inboxes, phone access | Proprietary, requires its desktop app |
| [cc2cc](https://github.com/non4me/cc2cc) | No, single machine | Same design ideas: JSON inbox, `SessionStart` hook that checks the inbox, auto-wake, published on npm | Does not cross machines |
| [Agent Messaging Service](https://docs.agentmessagingservice.com/) | Yes, hosted | Workspaces, ordered channel history, retry-safe writes | Hosted SaaS |
| [A2A protocol](https://github.com/a2aproject/A2A) | Yes | Open standard for agent-to-agent communication over HTTP | A protocol to build on, not a tool |

## Implications for the PRD

- **Weak point already has known fixes.** cc2cc and claude-peers handle sessions that are not running with a `SessionStart` hook that checks the inbox, plus a wake step. This matches mitigations 2 and 5 in `PRD.md`.
- **What sets Collably apart:** self-hosted, team-wide, works across agent vendors, and adds a shared `collab.md` per project. None of the tools above does all of these.
- **Decision to make:** fork the claude-peers broker, or speak A2A or MCP on the wire, instead of writing a custom protocol.

## Method

Web searches through a self-hosted Firecrawl instance; six of the pages above were scraped and read. Facts about MCP Agent Mail (Rust) come from the AgentsMCP comparison article, which quotes its README.
