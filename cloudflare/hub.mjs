import {landingResponse} from './landing.mjs'

const error = (status, message = null) => new Response(message, {status})
const valid = name => typeof name === 'string' && /^[a-zA-Z0-9][\w.-]{0,63}$/.test(name)
const hex = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
const encoder = new TextEncoder()
const INVITE_LIFETIME = 24 * 60 * 60 * 1000
const PAGE = 50

async function sha256(text) {
  const hash = await crypto.subtle.digest('SHA-256', encoder.encode(text))
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2,'0')).join('')
}

// Returns parsed JSON or an error response.
async function readBody(request) {
  let body = ''
  for await (const chunk of request.body?.pipeThrough(new TextDecoderStream()) ?? []) {
    body += chunk
    if (body.length > 20000) return error(413)
  }
  try { return JSON.parse(body) ?? {} } catch { return error(400) }
}

async function join(request, {DB, JOIN_LIMIT}) {
  const key = request.headers.get('CF-Connecting-IP') ?? 'local'
  if (!(await JOIN_LIMIT.limit({key})).success) return error(429, 'Too many attempts. Wait a minute')
  const body = await readBody(request)
  if (body instanceof Response) return body
  const {invite, token} = body
  if (!hex(invite) || !hex(token)) return error(400)
  const digest = await sha256(invite)
  const now = Date.now()
  // One transaction adds the device and uses up the invite. The last query also
  // answers a retry from the same device after a lost response.
  const [,, joined] = await DB.batch([
    DB.prepare(`
      INSERT INTO devices(digest,project,device,role)
      SELECT ?,project,device,role FROM invites WHERE digest=? AND used IS NULL AND expires>?
      ON CONFLICT DO NOTHING
    `).bind(token,digest,now),
    DB.prepare(`
      UPDATE invites SET used=? WHERE digest=? AND used IS NULL
      AND EXISTS(SELECT 1 FROM devices d WHERE d.digest=? AND d.project=invites.project AND d.device=invites.device)
    `).bind(now,digest,token),
    DB.prepare(`
      SELECT d.project, d.device, d.role FROM devices d
      JOIN invites i ON i.project=d.project AND i.device=d.device
      WHERE d.digest=? AND i.digest=? AND i.used IS NOT NULL AND d.revoked IS NULL
    `).bind(token,digest)
  ])
  return joined.results[0] ? Response.json(joined.results[0])
    : error(410, 'Invite is invalid, used, cancelled or expired. Ask the project owner for a new one')
}

async function manage(DB, identity, {op, device, role, invite}) {
  const {project} = identity
  if (op === 'members') {
    const {results} = await DB.prepare(
      'SELECT device, role FROM devices WHERE project=? AND revoked IS NULL ORDER BY device').bind(project).all()
    return Response.json(results)
  }
  if (identity.role !== 'owner') return error(403, 'Only project owners can do this')
  const now = Date.now()
  if (op === 'invites') {
    const {results} = await DB.prepare(`
      SELECT device, role, expires FROM invites WHERE project=? AND used IS NULL AND expires>? ORDER BY device
    `).bind(project,now).all()
    return Response.json(results.map(row => ({...row, expires:new Date(row.expires).toISOString()})))
  }
  if (!valid(device)) return error(400)
  if (op === 'cancel') {
    const {meta} = await DB.prepare('DELETE FROM invites WHERE project=? AND device=? AND used IS NULL')
      .bind(project,device).run()
    return meta.changes ? Response.json({cancelled:device}) : error(404, 'No pending invite for that device')
  }
  if (op === 'remove') {
    if (device === identity.device) return error(400, 'You cannot remove your own device')
    const {meta} = await DB.prepare('UPDATE devices SET revoked=? WHERE project=? AND device=? AND revoked IS NULL')
      .bind(now,project,device).run()
    return meta.changes ? Response.json({removed:device}) : error(404, 'No such device')
  }
  if (!hex(invite) || !['owner','member'].includes(role)) return error(400)
  const expires = now + INVITE_LIFETIME
  const created = await DB.prepare(`
    INSERT INTO invites(digest,project,device,role,expires) SELECT ?1,?2,?3,?4,?5
    WHERE NOT EXISTS(SELECT 1 FROM devices WHERE project=?2 AND device=?3)
    AND NOT EXISTS(SELECT 1 FROM invites WHERE project=?2 AND device=?3 AND used IS NULL AND expires>?6)
    ON CONFLICT DO NOTHING RETURNING digest
  `).bind(invite,project,device,role,expires,now).first()
  return created ? Response.json({device, expires:new Date(expires).toISOString()})
    : error(409, 'Device name is taken, reserved or already invited')
}

export default {
  async fetch(request, env) {
    const {DB} = env
    const path = new URL(request.url).pathname
    if (path === '/health' && request.method === 'GET') {
      await DB.prepare('SELECT 1 FROM devices LIMIT 1').first()
      return Response.json({service:'Collably', status:'ok'})
    }
    if (path === '/join' && request.method === 'POST') return join(request, env)
    if (path !== '/') return error(404)
    if (request.method === 'GET' || request.method === 'HEAD') return landingResponse(request.method)
    if (request.method !== 'POST') return error(405)
    const token = /^Bearer ([a-f0-9]{64})$/.exec(request.headers.get('Authorization'))
    if (!token) return error(401)
    const digest = await sha256(token[1])
    if (!(await env.DEVICE_LIMIT.limit({key:digest})).success) return error(429, 'Too many requests. Wait a minute')
    const identity = await DB.prepare('SELECT project, device, role FROM devices WHERE digest=? AND revoked IS NULL')
      .bind(digest).first()
    if (!identity) return error(401)
    const from = identity.device
    const message = await readBody(request)
    if (message instanceof Response) return message
    const {project, op, to, text, agent, replyTo, status, after} = message
    if (project !== identity.project) return error(403)
    if (['invite','invites','cancel','members','remove'].includes(op)) return manage(DB, identity, message)
    if (op === 'receive' || op === 'context') {
      if (after !== undefined && (!Number.isSafeInteger(after) || after < 0)) return error(400)
      const {results} = await DB.prepare(
        'SELECT seq, payload FROM messages WHERE project=? AND recipient IS ? AND seq>? ORDER BY seq LIMIT ?'
      ).bind(project, op === 'receive' ? from : null, after ?? 0, after === undefined ? -1 : PAGE).all()
      return Response.json(results.map(row => ({...JSON.parse(row.payload), seq:row.seq})))
    }
    if (!['send','append'].includes(op) || typeof text !== 'string' ||
        !text.trim() || text.length > 16000) return error(400)
    const row = {id:crypto.randomUUID(), project, from, to:op === 'send' ? to : null,
      text, time:new Date().toISOString()}
    if (op === 'send') {
      if (!valid(to) || !await DB.prepare('SELECT 1 FROM devices WHERE project=? AND device=? AND revoked IS NULL')
        .bind(project,to).first()) return error(400)
    }
    if (agent !== undefined) {
      if (op !== 'send' || replyTo !== undefined || !valid(agent)) return error(400)
      row.agent = agent
    }
    if (replyTo !== undefined) {
      if (op !== 'send' || typeof replyTo !== 'string' ||
          !['running','completed','failed'].includes(status)) return error(400)
      const task = await DB.prepare('SELECT payload FROM messages WHERE project=? AND id=? AND recipient=?')
        .bind(project,replyTo,from).first()
      const original = task && JSON.parse(task.payload)
      if (!original?.agent || original.from !== to) return error(400)
      Object.assign(row,{replyTo,status})
    }
    const inserted = await DB.prepare(`
      INSERT INTO messages(id,project,recipient,payload,task,status) VALUES(?,?,?,?,?,?)
      ON CONFLICT(project,task,status) DO NOTHING RETURNING id
    `).bind(row.id,project,row.to,JSON.stringify(row),row.replyTo ?? null,row.status ?? null).first()
    const result = inserted ?? await DB.prepare('SELECT id FROM messages WHERE project=? AND task=? AND status=?')
      .bind(project,replyTo,status).first()
    return Response.json(result)
  }
}
