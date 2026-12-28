# Project authentication

PRD § Local pilot. Bind each device token to one project on the hub. Support
multiple projects, including repeated device names, through project-add and
install HOST DEVICE PROJECT. Preserve the default project and existing keys
when redeploying from admin.json. Reject unbound legacy hub keys on startup.
Verify forged project requests fail across operations, valid exchanges and
restarts work, and a developer can connect without admin credentials.

Merged into PRD and SETUP.md. Loopback verification passed for migration, two projects, shared device names, forged requests and restart.
