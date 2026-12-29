# Cloudflare sample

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

This pilot returns full history and has no retention policy, invitation service or per-device rate limits. Use synthetic data only. The existing SSH installer targets the VPS and does not manage these profiles.
