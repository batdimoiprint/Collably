// Device-only relay preview. Forwards encrypted envelopes between connected devices.
// It keeps only an in-memory map of authenticated public keys to sockets and writes nothing to disk.
const {WebSocketServer} = require('ws')
const sodium = require('libsodium-wrappers')
const {randomBytes} = require('node:crypto')

const MAX_ENVELOPE = 192 * 1024
const AUTH = 'collably-relay-v1:'
const key = value => typeof value === 'string' && /^[A-Za-z0-9+/]{43}=$/.test(value)

module.exports = async function relay(port = 4790, host = '127.0.0.1') {
  await sodium.ready
  const sockets = new Map()
  const server = new WebSocketServer({port, host, maxPayload: MAX_ENVELOPE + 4096})
  const send = (ws, data) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(data))
  server.on('connection', ws => {
    const nonce = randomBytes(32).toString('base64')
    let me = null
    ws.alive = true
    ws.on('pong', () => { ws.alive = true })
    const timer = setTimeout(() => ws.close(4001, 'auth timeout'), 10000)
    send(ws, {t: 'challenge', nonce})
    ws.on('message', raw => {
      let m
      try { m = JSON.parse(raw) } catch { return ws.close(4002, 'bad frame') }
      if (!me) {
        let ok = false
        try {
          ok = m.t === 'auth' && key(m.pk) && typeof m.sig === 'string' &&
            sodium.crypto_sign_verify_detached(Buffer.from(m.sig, 'base64'), AUTH + nonce, Buffer.from(m.pk, 'base64'))
        } catch {}
        if (!ok) return ws.close(4003, 'auth failed')
        clearTimeout(timer)
        me = m.pk
        sockets.get(me)?.close(4004, 'replaced')
        sockets.set(me, ws)
        return send(ws, {t: 'ready'})
      }
      if (!key(m.to) || typeof m.id !== 'string' || m.id.length > 64) return send(ws, {t: 'error', id: m.id})
      const target = sockets.get(m.to)
      if (m.t === 'send') {
        if (typeof m.data !== 'string' || m.data.length > MAX_ENVELOPE) return send(ws, {t: 'error', id: m.id})
        if (target) send(target, {t: 'msg', from: me, id: m.id, data: m.data})
        send(ws, {t: 'status', id: m.id, to: m.to, online: Boolean(target)})
      } else if (m.t === 'ack') {
        if (target) send(target, {t: 'ack', from: me, id: m.id})
      } else send(ws, {t: 'error', id: m.id})
    })
    ws.on('close', () => {
      clearTimeout(timer)
      if (me && sockets.get(me) === ws) sockets.delete(me)
    })
  })
  const heartbeat = setInterval(() => {
    for (const ws of server.clients) {
      if (!ws.alive) { ws.terminate(); continue }
      ws.alive = false
      ws.ping()
    }
  }, 30000)
  server.on('close', () => clearInterval(heartbeat))
  await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject) })
  console.log('Relay listening on ws://' + (host.includes(':') ? '[' + host + ']' : host) + ':' + server.address().port)
  if (!['127.0.0.1', 'localhost', '::1'].includes(host))
    console.error('Not on loopback: put the relay behind HTTPS and give clients a wss:// URL.')
  return server
}
