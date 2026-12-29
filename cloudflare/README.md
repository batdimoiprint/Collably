# Cloudflare hub

This Worker implements the Collably hub protocol over HTTPS. D1 holds device token digests and message history. The sample uses two profiles on one workstation. No VPS or SSH tunnel is involved.

## Public landing page

`GET /` serves the [landing page](https://collably.kennyreyes.dev/) from `landing.mjs`. `HEAD /` returns the same headers without the body. Wrangler deploys the styles, script, local Monaspace fonts, license and SVGs in `public/` with the Worker. No build step is required.

The page uses the terminal portfolio's orange palette by default. The theme control saves the choice of orange, cobalt, paper or night in local storage when available. Use the numbered controls or keys 1–3 to see a message, a delegated task with status replies or a shared note pass between the worktime laptop and playtime desktop. Arrow keys also switch examples when a tab has focus. Reduced motion shows the completed exchange immediately.

The status indicator checks `GET /health` on load, when the page becomes visible, when connectivity returns and once a minute while visible. The demo summarizes CLI exchanges locally and never calls the authenticated `POST /` API. The zone injects Cloudflare Web Analytics, so the script policy also allows `https://static.cloudflareinsights.com`.

## Try the deployed sample

From the repository root on the provisioned workstation, run these commands.

```sh
sample="$HOME/.collably-cloudflare-sample"
COLLAB_HOME="$sample/alpha" node collab.cjs send beta "Hello from alpha"
COLLAB_HOME="$sample/beta" node collab.cjs receive
COLLAB_HOME="$sample/beta" node collab.cjs append "Review ready"
COLLAB_HOME="$sample/alpha" node collab.cjs context
pcore python3 cloudflare/test.py "$sample"
```

Use plain python3 where pcore is unavailable. The test creates dummy messages and runs a temporary /bin/cat worker. It checks MCP notes, replies, inbox isolation and denied requests. No AI account is required. There is no persistent polling process.

Keep both client.json files private. Each contains a different bearer token. Never copy a profile into the repository or point an existing worker at the sample. The public GET /health route checks D1 availability. POST / requires a valid device token and matching project.

## Recreate in a separate Cloudflare account

Use Node.js 20+, Python 3 and authenticated Wrangler 4. From this folder create a D1 database with `wrangler d1 create collably-sample-1228`. Replace database_id in wrangler.toml with the new ID. Verify your account and binding before proceeding.

```sh
wrangler d1 execute collably-sample-1228 --remote --file schema.sql
wrangler deploy
python3 provision.py https://YOUR-WORKER.workers.dev
```

Use the exact deployed HTTPS origin. Provisioning creates private local profiles and registers their SHA-256 digests. It refuses to overwrite a different hub's profiles. Reuse the same profiles on subsequent runs.

This pilot has no retention policy. Use synthetic data only. The existing SSH installer targets the VPS and does not manage these profiles.

## Managed invites

Managed onboarding runs on the hosted hub at `https://collably.kennyreyes.dev`. Use the isolated Worker for invite tests.

The operator creates a project and gets its first owner invite. The command uses the remote database in `wrangler.toml` unless you add other Wrangler D1 options.

```sh
node create-project.mjs https://YOUR-HUB your-project lead
```

The owner joins and invites others. Invites work once and expire after 24 hours. The hub stores only digests of invites and device tokens.

| Command | Who | Result |
| --- | --- | --- |
| `collab join` | Invited developer | Prompts for an invite and creates a private profile in `~/.collably/projects/PROJECT` |
| `collab invite DEVICE [--owner]` | Owner | Prints a one-time invite |
| `collab invites` | Owner | Lists pending invites |
| `collab cancel DEVICE` | Owner | Cancels a pending invite |
| `collab members` | Everyone in the project | Lists devices and roles |
| `collab remove DEVICE` | Owner | Rejects the device's token from its next request. Its name stays reserved |

Add `-p PROJECT` to choose a project when a machine has several. Without it, the CLI uses the original `client.json`, or the only joined project. For `send` and `append`, put `-p` first or last. Each project has its own MCP configuration and task worker, such as `collab mcp -p your-project`.

Workers on HTTPS hubs check every 10 seconds and request only new rows. Each running worker makes about 8,640 requests a day, against the Workers Free limit of 100,000 for the account. The rate limits in `wrangler.toml` are approximate and apply per Cloudflare location, so they are not a strict cap.

### Test and upgrade

`wrangler.test.toml` points to an isolated Worker and database. The test refuses to run against production.

```sh
pcore python3 test_invites.py https://YOUR-TEST-WORKER.workers.dev
```

To upgrade an older database, back it up with `wrangler d1 export`, run `migrate-invites.sql` once, then deploy the Worker. The previous Worker code still runs on the migrated schema.
