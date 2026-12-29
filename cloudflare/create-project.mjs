// Create a project on a managed hub and print its first owner invite.
// Usage: node create-project.mjs HUB_URL PROJECT DEVICE [wrangler d1 options]
import {execFileSync} from 'node:child_process'
import {createHash, randomBytes} from 'node:crypto'
import {fileURLToPath} from 'node:url'

const [hub, project, device, ...options] = process.argv.slice(2)
const valid = name => /^[a-zA-Z0-9][\w.-]{0,63}$/.test(name ?? '')
if (!hub || !valid(project) || !valid(device)) throw Error('Expected HUB_URL PROJECT DEVICE [wrangler d1 options]')
const url = new URL(hub).origin
const secret = randomBytes(32).toString('hex')
const digest = createHash('sha256').update(secret).digest('hex')
const now = Date.now()
// Names match a strict pattern above, so they are safe inside these literals.
const sql = `INSERT INTO invites(digest,project,device,role,expires)
  SELECT '${digest}','${project}','${device}','owner',${now + 86400000}
  WHERE NOT EXISTS(SELECT 1 FROM devices WHERE project='${project}')
  AND NOT EXISTS(SELECT 1 FROM invites WHERE project='${project}' AND used IS NULL AND expires>${now})
  RETURNING digest`
const output = execFileSync('wrangler', ['d1','execute','DB','--json','--command',sql,
  ...(options.length ? options : ['--remote'])],
  {cwd:fileURLToPath(new URL('.', import.meta.url)), encoding:'utf8', stdio:['ignore','pipe','inherit']})
if (!JSON.parse(output)[0].results.length) throw Error('Project already exists or has a pending owner invite')
const invite = 'collab1.' + Buffer.from(JSON.stringify([url,project,device,secret])).toString('base64url')
console.log(`Created ${project}. This owner invite works once and expires in 24 hours.\n\ncollab join ${invite}`)
