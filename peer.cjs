// Device-only relay preview client. Keys, membership, inbox, notes and the outbox live in the
// local profile. The relay only sees public keys and encrypted envelopes.
const fs = require('node:fs')
const path = require('node:path')
const {randomBytes, randomUUID, createHash} = require('node:crypto')
const {setTimeout: delay} = require('node:timers/promises')
const sodium = require('libsodium-wrappers')
const WebSocket = require('ws')

const PREFIX = 'collab1r.'
const AUTH = 'collably-relay-v1:'
const TEXT = 16000
const STATUSES = ['running', 'completed', 'failed', 'rejected']
const b64 = value => Buffer.from(value).toString('base64')
const bin = value => new Uint8Array(Buffer.from(value, 'base64'))
const sha256 = value => createHash('sha256').update(value).digest('hex')
const now = () => new Date().toISOString()
const clean = text => String(text).replace(/[\x00-\x1f\x7f]/g, ' ')

function relayUrl(value) {
  const url = new URL(value)
  const loopback = url.protocol === 'ws:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
  if (url.protocol !== 'wss:' && !loopback) throw Error('Relays require wss:// (ws:// only on loopback)')
  if (url.search || url.hash || url.username || url.password) throw Error('Expected a relay URL without query or credentials')
  return url.href
}

function decodeInvite(value, check) {
  try {
    const fields = JSON.parse(Buffer.from(value.trim().slice(PREFIX.length), 'base64url'))
    const [relay, project, device, secret, owner, sign, box, expires, ...extra] = fields
    if (extra.length || !/^[a-f0-9]{64}$/.test(secret) || !Number.isInteger(expires)) throw Error()
    for (const key of [sign, box]) if (bin(key).length !== 32) throw Error()
    return {relay: relayUrl(relay), project: check(project), device: check(device), secret,
      owner: {device: check(owner), sign, box}, expires}
  } catch { throw Error('Invalid invite. Copy the complete code, starting with ' + PREFIX) }
}

function profile(dir, check) {
  const file = name => path.join(dir, name)
  const has = name => fs.existsSync(file(name))
  const read = (name, fallback) => has(name) ? JSON.parse(fs.readFileSync(file(name), 'utf8')) : fallback
  const save = (name, data) => {
    fs.writeFileSync(file(name + '.tmp'), JSON.stringify(data), {mode: 0o600})
    fs.renameSync(file(name + '.tmp'), file(name))
  }
  const peer = () => read('peer.json') || read('peer-join.json')
  const me = () => read('device.json')
  const isOwner = () => peer().device === peer().owner.device
  const roster = () => {
    const signed = read('roster.json')
    return signed ? JSON.parse(signed.body) : null
  }
  const member = name => {
    const members = roster()?.members || {}
    return Object.hasOwn(members, name) ? members[name] : undefined
  }
  const nameOf = sign => Object.entries(roster()?.members || {}).find(([, m]) => m.sign === sign)?.[0]

  function signRoster(body) {
    const text = JSON.stringify(body)
    const signed = {body: text, sig: b64(sodium.crypto_sign_detached(text, bin(me().sign.sk)))}
    save('roster.json', signed)
    pruneOutbox()
    return signed
  }
  function verifyRoster(signed) {
    const {owner, project} = peer()
    try {
      if (!sodium.crypto_sign_verify_detached(bin(signed.sig), signed.body, bin(owner.sign))) return null
      const body = JSON.parse(signed.body)
      return body.project === project && Number.isInteger(body.version) ? body : null
    } catch { return null }
  }
  function applyRoster(signed) {
    const body = verifyRoster(signed)
    if (!body || body.version <= (roster()?.version ?? 0)) return false
    save('roster.json', signed)
    pruneOutbox()
    return true
  }

  function seal(box, payload) {
    const nonce = sodium.randombytes_buf(sodium.crypto_box_NONCEBYTES)
    const cipher = sodium.crypto_box_easy(JSON.stringify(payload), nonce, bin(box), bin(me().box.sk))
    return JSON.stringify({box: me().box.pk, n: b64(nonce), c: b64(cipher)})
  }
  function unseal(data, expected) {
    const {box, n, c} = JSON.parse(data)
    if (expected && box !== expected) throw Error('Unexpected key')
    const plain = sodium.crypto_box_open_easy(bin(c), bin(n), bin(box), bin(me().box.sk))
    return {box, payload: JSON.parse(Buffer.from(plain).toString('utf8'))}
  }

  // Content is encrypted for one device when queued. Entries for removed devices are dropped.
  function enqueue(name, payload, target) {
    const recipient = target || member(name)
    if (!recipient) throw Error('Unknown device: ' + name)
    const entry = {id: payload.id, to: name, sign: recipient.sign, data: seal(recipient.box, payload), system: Boolean(target)}
    save('outbox.json', [...read('outbox.json', []), entry])
  }
  function pruneOutbox() {
    const outbox = read('outbox.json', [])
    const kept = outbox.filter(e => e.system || member(e.to)?.sign === e.sign)
    if (kept.length !== outbox.length) save('outbox.json', kept)
  }
  const removeOutbox = (id, sign) => save('outbox.json', read('outbox.json', []).filter(e => !(e.id === id && e.sign === sign)))
  const text = value => {
    if (typeof value !== 'string' || !value.trim() || value.length > TEXT) throw Error('Expected text up to ' + TEXT + ' characters')
    return value
  }
  const payload = (kind, fields) => ({kind, id: randomUUID(), project: peer().project, from: peer().device, time: now(), ...fields})

  function seen(id) {
    const ids = read('seen.json', [])
    if (ids.includes(id)) return true
    save('seen.json', [...ids, id].slice(-5000))
    return false
  }

  function welcomeNotes() {
    const notes = []
    let size = 0
    for (const note of read('context.json', []).toReversed()) {
      size += JSON.stringify(note).length
      if (size > 100000) break
      notes.unshift(note)
    }
    return notes
  }

  function admit(join, box, from) {
    const {project, device} = peer()
    const target = {sign: from, box}
    let reason
    try { check(join.device) } catch { return }
    const invites = read('invites.json', {})
    const invite = Object.hasOwn(invites, join.device) ? invites[join.device] : null
    if (!invite || invite.hash !== sha256(String(join.secret))) reason = 'Invalid invite'
    else if (invite.usedBy && invite.usedBy !== from) reason = 'Invite already used'
    else if (!invite.usedBy && Date.now() > invite.expires) reason = 'Invite expired'
    if (reason) return enqueue(join.device, payload('denied', {reason}), target)
    let signed = read('roster.json')
    if (!invite.usedBy) {
      invite.usedBy = from
      save('invites.json', invites)
      const body = roster()
      body.members[join.device] = {sign: from, box}
      body.version += 1
      signed = signRoster(body)
      for (const name of Object.keys(body.members))
        if (![device, join.device].includes(name)) enqueue(name, payload('roster', {roster: signed}))
    }
    enqueue(join.device, payload('welcome', {roster: signed, notes: welcomeNotes()}), target)
    return {event: 'admitted', device: join.device, project}
  }

  // Returns an event for the caller or undefined. Unreadable or unauthorized envelopes are dropped.
  function incoming(from, data) {
    const cfg = peer()
    let name = nameOf(from), opened
    try {
      if (name) opened = unseal(data, member(name).box)
      else if (from === cfg.owner.sign && !has('peer.json')) { name = cfg.owner.device; opened = unseal(data, cfg.owner.box) }
      else if (isOwner()) {
        opened = unseal(data)
        const join = opened.payload
        if (join.kind !== 'join' || join.sign !== from || join.box !== opened.box || join.project !== cfg.project) return
        return admit(join, opened.box, from)
      } else return
    } catch { return }
    const m = opened.payload
    if (m.from !== name || m.project !== cfg.project || typeof m.id !== 'string' || seen(m.id)) return
    const fromOwner = name === cfg.owner.device && from === cfg.owner.sign
    if (m.kind === 'welcome' || m.kind === 'denied') {
      if (!fromOwner || has('peer.json')) return
      if (m.kind === 'denied') return {event: 'denied', reason: clean(m.reason).slice(0, 200)}
      const body = verifyRoster(m.roster)
      if (!body || body.members[cfg.device]?.sign !== me().sign.pk) return {event: 'denied', reason: 'Owner sent an invalid roster'}
      save('roster.json', m.roster)
      const notes = Array.isArray(m.notes) ? m.notes.filter(n => n && typeof n.text === 'string' && typeof n.id === 'string') : []
      save('context.json', notes.map(({id, from, text, time}) => ({id, from: clean(from), text, time})))
      save('peer.json', cfg)
      fs.unlinkSync(file('peer-join.json'))
      return {event: 'joined'}
    }
    if (m.kind === 'roster') return fromOwner && applyRoster(m.roster) ? {event: 'roster'} : undefined
    if (typeof m.text !== 'string' || m.text.length > TEXT + 100) return
    if (m.kind === 'note') {
      const note = {id: m.id, from: name, text: m.text, time: m.time}
      save('context.json', [...read('context.json', []), note])
      return {event: 'note', ...note}
    }
    const row = {id: m.id, from: name, to: cfg.device, text: m.text, time: m.time}
    if (m.kind === 'task') {
      try { row.agent = check(m.agent) } catch { return }
      row.status = 'proposed'
    } else if (m.kind === 'reply') {
      if (read('tasks.json', {})[m.replyTo] !== name || !STATUSES.includes(m.status)) return
      Object.assign(row, {replyTo: m.replyTo, status: m.status})
    } else if (m.kind !== 'message') return
    save('inbox.json', [...read('inbox.json', []), row])
    return {event: m.kind, ...row}
  }

  async function open(onEvent = () => {}) {
    await sodium.ready
    const cfg = peer(), keys = me()
    const ws = new WebSocket(cfg.relay, {handshakeTimeout: 5000, maxPayload: 256 * 1024})
    const outstanding = new Map()
    let idle = () => {}
    const settleOne = (key, value) => {
      outstanding.get(key)?.(value)
      outstanding.delete(key)
      if (!outstanding.size) idle()
    }
    const closed = new Promise(resolve => ws.once('close', (code, reason) => resolve(String(reason || code))))
    const api = {
      ws, closed,
      push(entry) {
        const key = entry.id + ' ' + entry.sign
        return new Promise(resolve => {
          outstanding.set(key, resolve)
          ws.send(JSON.stringify({t: 'send', to: entry.sign, id: entry.id, data: entry.data}))
        })
      },
      flush() {
        if (ws.readyState !== ws.OPEN) return
        for (const entry of read('outbox.json', []))
          if ((entry.system || member(entry.to)?.sign === entry.sign) && !outstanding.has(entry.id + ' ' + entry.sign)) api.push(entry)
      },
      settle(ms) {
        return new Promise(resolve => {
          if (!outstanding.size) return resolve()
          idle = resolve
          setTimeout(resolve, ms)
        })
      },
      close() { ws.close() }
    }
    await new Promise((resolve, reject) => {
      ws.once('error', () => reject(Error('Could not reach the relay at ' + cfg.relay)))
      closed.then(reason => reject(Error('Relay closed the connection: ' + reason)))
      ws.on('message', raw => {
        let m
        try { m = JSON.parse(raw) } catch { return }
        if (m.t === 'challenge')
          ws.send(JSON.stringify({t: 'auth', pk: keys.sign.pk, sig: b64(sodium.crypto_sign_detached(AUTH + m.nonce, bin(keys.sign.sk)))}))
        else if (m.t === 'ready') resolve()
        else if (m.t === 'status' && !m.online) settleOne(m.id + ' ' + m.to, false)
        else if (m.t === 'ack') {
          removeOutbox(m.id, m.from)
          settleOne(m.id + ' ' + m.from, true)
        } else if (m.t === 'msg') {
          const event = incoming(m.from, m.data)
          // Acknowledge only after the envelope is stored or deliberately dropped.
          ws.send(JSON.stringify({t: 'ack', to: m.from, id: m.id}))
          if (event) onEvent(event)
          api.flush()
        }
      })
    })
    ws.on('error', () => {})
    return api
  }

  const sessionAlive = () => {
    if (!has('session.pid')) return false
    try { process.kill(Number(fs.readFileSync(file('session.pid'), 'utf8')), 0); return true }
    catch (error) { return error.code !== 'ESRCH' }
  }
  // Try to deliver queued envelopes now. Undelivered ones stay in the local outbox.
  async function deliver(match) {
    const pending = () => read('outbox.json', []).some(match)
    if (sessionAlive()) {
      for (let i = 0; i < 20 && pending(); i++) await delay(250)
    } else {
      let session
      try { session = await open() } catch { return false }
      try {
        session.flush()
        await session.settle(3000)
      } finally { session.close() }
    }
    return !pending()
  }

  async function call(op, args = {}) {
    await sodium.ready
    if (!has('peer.json')) throw Error('Join has not finished for this project')
    const self = peer().device
    if (!member(self)) throw Error('This device was removed from the project')
    if (op === 'receive') return read('inbox.json', [])
    if (op === 'context') return read('context.json', [])
    if (op === 'send') {
      const to = check(args.to)
      if (!member(to)) throw Error('Unknown device: ' + to)
      const m = payload(args.agent ? 'task' : 'message', {text: text(args.text)})
      if (args.agent) {
        m.agent = check(args.agent)
        save('tasks.json', {...read('tasks.json', {}), [m.id]: to})
      }
      enqueue(to, m)
      const delivered = await deliver(e => e.id === m.id)
      return {id: m.id, delivered, ...(delivered ? {} : {queued: 'Waiting in the local outbox until ' + to + ' is connected'})}
    }
    if (op === 'append') {
      const m = payload('note', {text: text(args.text)})
      save('context.json', [...read('context.json', []), {id: m.id, from: self, text: m.text, time: m.time}])
      for (const name of Object.keys(roster().members)) if (name !== self) enqueue(name, m)
      return {id: m.id, delivered: await deliver(e => e.id === m.id)}
    }
    throw Error('Unknown operation')
  }

  async function decide(id, approve) {
    await sodium.ready
    const inbox = read('inbox.json', [])
    const row = inbox.find(r => r.id === id && r.agent)
    if (!row) throw Error('No task with id ' + id)
    if (row.status !== 'proposed') throw Error('Task already ' + row.status)
    if (!member(row.from)) throw Error('Sender is no longer a member')
    const mark = status => save('inbox.json', read('inbox.json', []).map(r => r.id === id ? {...r, status} : r))
    const reply = (status, body) => enqueue(row.from, payload('reply',
      {replyTo: id, status, text: '[' + row.agent + ' ' + status + '] ' + body.slice(0, 15000)}))
    if (!approve) {
      mark('rejected')
      reply('rejected', 'Declined by receiver')
    } else {
      mark('approved')
      reply('running', 'Task approved')
      const providers = require('./providers.cjs')
      const policy = read('worker.json', {})
      const adapter = policy.agents?.[row.agent] || providers.discover()[row.agent]
      let result
      try {
        if (!adapter) throw Error('Agent not installed: ' + row.agent)
        const output = await providers.run(adapter, row.text, policy.cwd || process.cwd())
        result = {status: 'completed', text: output.trim() || 'Finished without output'}
      } catch (error) { result = {status: 'failed', text: error.message || 'Agent failed'} }
      mark(result.status)
      reply(result.status, result.text)
    }
    const delivered = await deliver(e => e.to === row.from)
    return {id, status: read('inbox.json', []).find(r => r.id === id).status, delivered}
  }

  async function connect() {
    await sodium.ready
    if (!has('peer.json')) throw Error('Join has not finished for this project')
    if (sessionAlive()) throw Error('Already connected in another terminal')
    fs.writeFileSync(file('session.pid'), String(process.pid), {mode: 0o600})
    const stop = () => { try { fs.unlinkSync(file('session.pid')) } catch {} ; process.exit(0) }
    process.once('SIGINT', stop)
    process.once('SIGTERM', stop)
    const {relay, project, device} = peer()
    const show = e => {
      if (e.event === 'admitted') console.log('Admitted ' + e.device + ' to ' + e.project)
      else if (e.event === 'roster') console.log('Membership updated')
      else if (e.event === 'note') console.log('note from ' + e.from + ': ' + clean(e.text))
      else if (e.event === 'task') console.log('task ' + e.id + ' from ' + e.from + ' for ' + e.agent + ': ' + clean(e.text) +
        '\n  Run: collab approve ' + e.id + ' -p ' + project + '  (or collab reject ...)')
      else if (e.event === 'reply') console.log(clean(e.text))
      else if (e.event === 'message') console.log('message from ' + e.from + ': ' + clean(e.text))
    }
    for (let wait = 1000; ; wait = Math.min(wait * 2, 30000)) {
      try {
        const session = await open(show)
        wait = 1000
        console.log('Connected to ' + relay + ' as ' + device + ' in ' + project)
        session.flush()
        const timer = setInterval(() => session.flush(), 2000)
        console.error('Disconnected: ' + await session.closed)
        clearInterval(timer)
      } catch (error) { console.error(error.message) }
      await delay(wait)
    }
  }

  async function manage(op, args) {
    await sodium.ready
    const cfg = peer()
    if (!has('peer.json')) throw Error('Join has not finished for this project')
    if (op === 'members') return console.log(JSON.stringify(Object.keys(roster().members).map(device =>
      ({device, role: device === cfg.owner.device ? 'owner' : 'member'})), null, 2))
    if (!isOwner()) throw Error('Only the project owner can ' + op)
    const invites = read('invites.json', {})
    if (op === 'invites') return console.log(JSON.stringify(Object.entries(invites).map(([device, i]) =>
      ({device, expires: new Date(i.expires).toISOString(), used: Boolean(i.usedBy)})), null, 2))
    const ttlAt = args.indexOf('--ttl')
    const ttl = ttlAt < 0 ? 86400 : Number(args[ttlAt + 1])
    const rest = ttlAt < 0 ? args : args.toSpliced(ttlAt, 2)
    const [device, ...extra] = rest
    if (extra.length || !device || (op !== 'invite' && ttlAt >= 0)) throw Error('Expected ' + op + ' DEVICE' + (op === 'invite' ? ' [--ttl SECONDS]' : ''))
    check(device)
    if (op === 'cancel') {
      if (!Object.hasOwn(invites, device) || invites[device].usedBy) throw Error('No unused invite for ' + device)
      delete invites[device]
      save('invites.json', invites)
      return console.log('Cancelled invite for ' + device)
    }
    if (op === 'invite') {
      if (!Number.isInteger(ttl) || ttl < 1 || ttl > 604800) throw Error('--ttl must be 1 to 604800 seconds')
      if (member(device)) throw Error(device + ' is already a member')
      const secret = randomBytes(32).toString('hex')
      const expires = Date.now() + ttl * 1000
      save('invites.json', {...invites, [device]: {hash: sha256(secret), expires}})
      const {owner} = cfg
      const code = PREFIX + Buffer.from(JSON.stringify([cfg.relay, cfg.project, device, secret,
        owner.device, owner.sign, owner.box, expires])).toString('base64url')
      console.log('Send this privately to the developer. It works once and expires ' + new Date(expires).toISOString() + '.')
      console.log('Keep collab connect -p ' + cfg.project + ' running so the join can be approved.\n')
      return console.log('npm install -g collably\ncollab join ' + code)
    }
    if (op === 'remove') {
      if (device === cfg.device) throw Error('The owner cannot remove itself')
      const body = roster()
      if (!Object.hasOwn(body.members, device)) throw Error('Unknown device: ' + device)
      delete body.members[device]
      body.version += 1
      const signed = signRoster(body)
      delete invites[device]
      save('invites.json', invites)
      for (const name of Object.keys(body.members))
        if (name !== cfg.device) enqueue(name, payload('roster', {roster: signed}))
      return deliver(e => !e.system).then(() => console.log('Removed ' + device + '. Remaining members get the signed roster when they connect.'))
    }
    throw Error('Unknown operation')
  }

  return {call, decide, connect, manage, open, read, save, has, file, peer}
}

const newKeys = () => {
  const sign = sodium.crypto_sign_keypair(), box = sodium.crypto_box_keypair()
  return {sign: {pk: b64(sign.publicKey), sk: b64(sign.privateKey)}, box: {pk: b64(box.publicKey), sk: b64(box.privateKey)}}
}

async function create(dir, check, project, device, relay) {
  await sodium.ready
  if (fs.existsSync(path.join(dir, 'peer.json')) || fs.existsSync(path.join(dir, 'client.json'))) throw Error('Project already exists: ' + project)
  fs.mkdirSync(dir, {recursive: true, mode: 0o700})
  const p = profile(dir, check)
  const keys = newKeys()
  p.save('device.json', keys)
  p.save('peer.json', {relay: relayUrl(relay), project: check(project), device: check(device),
    owner: {device, sign: keys.sign.pk, box: keys.box.pk}})
  const body = JSON.stringify({project, version: 1, members: {[device]: {sign: keys.sign.pk, box: keys.box.pk}}})
  p.save('roster.json', {body, sig: b64(sodium.crypto_sign_detached(body, bin(keys.sign.sk)))})
  console.log('Created ' + project + ' as ' + device + ' on ' + relayUrl(relay) + '. Next: collab invite DEVICE -p ' + project)
}

async function join(code, profileDir, check) {
  await sodium.ready
  const invite = decodeInvite(code, check)
  const dir = profileDir(invite.project)
  if (fs.existsSync(path.join(dir, 'peer.json')) || fs.existsSync(path.join(dir, 'client.json'))) throw Error('Already joined to project: ' + invite.project)
  if (Date.now() > invite.expires) throw Error('Invite expired')
  fs.mkdirSync(dir, {recursive: true, mode: 0o700})
  const p = profile(dir, check)
  if (!p.has('device.json')) p.save('device.json', newKeys())
  const {relay, project, device, owner} = invite
  p.save('peer-join.json', {relay, project, device, owner})
  const keys = p.read('device.json')
  console.error('Joining ' + project + ' as ' + device + ' through ' + relay)
  let answer
  const answered = new Promise(resolve => { answer = resolve })
  const session = await p.open(event => { if (['joined', 'denied'].includes(event.event)) answer(event) })
  const request = {kind: 'join', id: randomUUID(), project, from: device, device, secret: invite.secret,
    sign: keys.sign.pk, box: keys.box.pk, time: now()}
  const nonce = sodium.randombytes_buf(sodium.crypto_box_NONCEBYTES)
  const data = JSON.stringify({box: keys.box.pk, n: b64(nonce),
    c: b64(sodium.crypto_box_easy(JSON.stringify(request), nonce, bin(owner.box), bin(keys.box.sk)))})
  const offline = session.push({id: request.id, sign: owner.sign, data}).then(ok => ok ? null : {event: 'offline'})
  const result = await Promise.race([answered, offline.then(r => r || answered), delay(15000, {event: 'timeout'})])
  session.close()
  if (result.event === 'joined') return console.log('Joined ' + project + ' as ' + device + '. Run collab connect -p ' + project + ' to receive messages.')
  if (result.event === 'denied') {
    fs.rmSync(dir, {recursive: true, force: true})
    throw Error('Join refused: ' + result.reason)
  }
  // Keep the keys so a retry with the same invite is recognized by the owner.
  throw Error('The owner is offline. Ask them to run collab connect -p ' + project + ', then run the same join again.')
}

module.exports = {PREFIX, profile, create, join, relayUrl}
