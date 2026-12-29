import {landingResponse} from './landing.mjs'

const error = status => new Response(null, {status})
const valid = name => typeof name === 'string' && /^[a-zA-Z0-9][\w.-]{0,63}$/.test(name)
const encoder = new TextEncoder()

export default {
  async fetch(request, {DB}) {
    const path = new URL(request.url).pathname
    if (path === '/health' && request.method === 'GET') {
      await DB.prepare('SELECT 1 FROM devices LIMIT 1').first()
      return Response.json({service:'Collably', status:'ok'})
    }
    if (path !== '/') return error(404)
    if (request.method === 'GET' || request.method === 'HEAD') return landingResponse(request.method)
    if (request.method !== 'POST') return error(405)
    const token = /^Bearer ([a-f0-9]{64})$/.exec(request.headers.get('Authorization'))
    if (!token) return error(401)
    const hash = await crypto.subtle.digest('SHA-256', encoder.encode(token[1]))
    const digest = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2,'0')).join('')
    const identity = await DB.prepare('SELECT project, device FROM devices WHERE digest=?').bind(digest).first()
    if (!identity) return error(401)
    const from = identity.device
    let body = ''
    for await (const chunk of request.body?.pipeThrough(new TextDecoderStream()) ?? []) {
      body += chunk
      if (body.length > 20000) return error(413)
    }
    let message
    try { message = JSON.parse(body) } catch { return error(400) }
    const {project, op, to, text, agent, replyTo, status} = message ?? {}
    if (project !== identity.project) return error(403)
    if (op === 'receive' || op === 'context') {
      const {results} = await DB.prepare(
        'SELECT payload FROM messages WHERE project=? AND recipient IS ? ORDER BY seq'
      ).bind(project, op === 'receive' ? from : null).all()
      return Response.json(results.map(row => JSON.parse(row.payload)))
    }
    if (!['send','append'].includes(op) || typeof text !== 'string' ||
        !text.trim() || text.length > 16000) return error(400)
    const row = {id:crypto.randomUUID(), project, from, to:op === 'send' ? to : null,
      text, time:new Date().toISOString()}
    if (op === 'send') {
      if (!valid(to) || !await DB.prepare('SELECT 1 FROM devices WHERE project=? AND device=?')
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
