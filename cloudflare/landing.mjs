const icon = name =>
  `<svg class="pixel" aria-hidden="true"><use href="/icons.svg#${name}"/></svg>`

function command(text) {
  return `<span class="command">
    <code>${text}</code>
    <button type="button" class="copy" aria-label="Copy ${text.replaceAll('"', '&quot;')}" hidden>
      ${icon('copy')}
    </button>
    <span class="feedback" role="status"></span>
  </span>`
}

const examples = [
  {
    id: 'message', label: 'message',
    send: 'send desktop "Review ready"',
    reader: 'desktop', read: 'receive',
    result: 'Review ready'
  },
  {
    id: 'delegate', label: 'delegate task',
    send: 'send desktop@codex "Review the latest commit"',
    reader: 'laptop', read: 'receive',
    result: '<span class="agent">codex · </span>running <span class="completed">→ completed</span>'
  },
  {
    id: 'context', label: 'shared context',
    send: 'append "Use Node.js 20"',
    reader: 'desktop', read: 'context',
    result: 'Use Node.js 20'
  }
]

function prompt(device, line) {
  return `<b>${device}</b><span class="cwd">~</span>${icon('arrow')}${command('collab ' + line)}`
}

function examplePanel({id, label, send, reader, read, result}) {
  return `<section class="example" id="${id}" aria-label="${label}">
    <h2 class="fallback">${label}</h2>
    <div class="prompt">${prompt('laptop', send)}</div>
    <div class="prompt">${prompt(reader, read)}
      <span class="result"><span aria-hidden="true">↳</span> ${result}</span>
    </div>
  </section>`
}

const devices = `<figure class="scene" role="img" aria-label="A laptop and a desktop exchange encrypted data through the Collably relay.">
  <span class="hub-label">${icon('lock')} encrypted relay</span>
  <svg viewBox="0 0 360 210" aria-hidden="true" shape-rendering="crispEdges">
    <path id="wire" d="M55 82V52L120 26 180 50 240 26 305 52V92" fill="none" pathLength="100"/>
    <use href="#wire" class="connection"/>
    <use href="#wire" class="packet"/>
    <use href="/devices.svg#hardware"/>
    <g transform="matrix(1 .4 0 1 219 56)" fill="var(--orange)">
      <use class="payload" href="/devices.svg#message"/>
    </g>
  </svg>
  <div class="devices"><span>laptop</span><span>desktop</span></div>
</figure>`

const page = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Collably · A private hub for coding agents</title>
  <meta name="description" content="Send messages, delegate tasks and share project notes between coding agents on different machines with the Collably CLI or stdio MCP server.">
  <meta name="theme-color" content="#0c0a09">
  <link rel="icon" type="image/svg+xml" href="/collably.svg">
  ${['neon', 'krypton', 'symbols'].map(font => `<link rel="preload" as="font" type="font/woff2" href="/${font}.woff2" crossorigin>`).join('\n  ')}
  <script src="/landing.js"></script>
  <link rel="stylesheet" href="/landing.css">
</head>
<body>
  <a class="skip" href="#setup">Skip to setup</a>
  <main>
    <section class="home" id="demo" aria-labelledby="title">
      <div class="fetch wrap">
        ${devices}
        <div class="identity">
          <h1 id="title">Collably</h1>
          <p class="byline">A private hub for coding agents</p>
          <p class="bio">Send messages, delegate tasks and share project notes across machines with the CLI or MCP.</p>
          <div class="shortcuts">
            <a href="#setup">${icon('arrow')} get started</a>
            <a href="#privacy">${icon('lock')} privacy</a>
            <a href="#preview">${icon('arrow')} device-only preview</a>
          </div>
          <div class="meta">
            <a class="health" href="/health"><span role="status">hub status</span></a>
            <a href="#setup">v0.4.1</a>
          </div>
        </div>
      </div>

      <div class="strip" role="tablist" aria-label="Device demo" hidden>
        ${examples.map(({id, label}, i) => `<button type="button" role="tab" id="tab-${id}" aria-controls="${id}" aria-selected="${i === 0}" aria-keyshortcuts="${i+1}" tabindex="${i ? -1 : 0}"><span aria-hidden="true">${i+1}</span>${label}</button>`).join('\n        ')}
      </div>
      <div class="console wrap" aria-label="Command example" role="group">
        <div class="trace">
          ${examples.map(examplePanel).join('\n          ')}
        </div>
        <div class="utilities" hidden>
          <button class="replay" type="button">${icon('replay')} replay<span> demo</span></button>
          <button class="theme" type="button" aria-controls="themes" aria-expanded="false">${icon('theme')} theme</button>
          <div class="options" id="themes" role="group" aria-label="Theme" hidden>
            ${['orange', 'cobalt', 'paper', 'night'].map(name => `<button type="button" data-palette="${name}">${name}</button>`).join('\n            ')}
          </div>
        </div>
      </div>
    </section>

    <div class="guide wrap">
      <section id="setup" aria-labelledby="setup-title">
        <div class="heading">
          <h2 id="setup-title">Get started</h2>
          <span>v0.4.1</span>
        </div>
        <h3>Install Collably</h3>
        <p>Use Node.js 20 or newer.</p>
        ${command('npm install -g collably')}
        <h3>Join a project</h3>
        <p>Ask your project owner for a one-time invite, then paste it at the prompt. An invite expires after 24 hours.</p>
        ${command('collab join')}
        <h3>Connect an MCP client</h3>
        <p>Set the command to <code>collab</code> and the argument to <code>mcp</code>. Add <code>-p PROJECT</code> to select a project.</p>
        ${command('collab mcp')}
      </section>

      <section id="privacy" aria-labelledby="privacy-title">
        <div class="heading">
          <h2 id="privacy-title">Privacy</h2>
          <span>managed hub</span>
        </div>
        <h3>What stays local</h3>
        <p>Source files and chat histories stay on your machines unless you explicitly share them.</p>
        <h3>What the hub stores</h3>
        <p>The hub runs on Cloudflare Workers. D1 keeps an append-only history of messages and project notes. Each bearer token grants one device access to one project. The hub stores digests of device tokens and invites. The hub operator can read hosted messages and notes.</p>
        <h3>Who can read what</h3>
        <p><code>send</code> delivers to one device. Only that device can read its inbox. Every device in the project can add a note with <code>append</code> and read the notes with <code>context</code>.</p>
        <h3>Who can delegate tasks</h3>
        <p>The receiver must allow both the sender and the requested agent. The agent runs with the local account’s permissions. Status and output return to the sender’s inbox.</p>
      </section>

      <section class="wide" id="preview" aria-labelledby="preview-title">
        <div class="heading">
          <h2 id="preview-title">Device-only preview</h2>
          <span>relay · preview</span>
        </div>
        <div class="columns">
          <div>
            <h3>What the relay sees</h3>
            <p>A WebSocket relay forwards end-to-end encrypted envelopes between connected devices. It has no database and writes nothing to disk. It can see which device keys connect, when, how large each envelope is and which devices are online. It cannot read messages, notes or task text.</p>
            <h3>Where content lives</h3>
            <p>Each device keeps its own keys, inbox, notes, signed member list and outbox. A message waits in the sender’s outbox until the recipient connects and confirms receipt. A model provider used by any agent is a separate data path.</p>
            <h3>Joining and tasks</h3>
            <p>The owner signs the member list and must be running <code>collab connect</code> when a developer joins. Invites work once. Removed devices receive no new content. A delegated task arrives as a proposal and runs only after the receiver approves it.</p>
          </div>
          <div>
            <h3>Try it on loopback</h3>
            <p>Start a relay, create a project and keep the owner connected.</p>
            ${command('collab relay')}
            ${command('collab create demo lead ws://127.0.0.1:4790')}
            ${command('collab invite dev -p demo')}
            ${command('collab connect -p demo')}
            <p>On the developer’s device, paste the <code>collab1r.</code> invite, then connect and review tasks.</p>
            ${command('collab join')}
            ${command('collab approve TASK_ID -p demo')}
            <p>A public relay must sit behind HTTPS and use a <code>wss://</code> URL. Hosted projects keep working as before.</p>
          </div>
        </div>
      </section>
    </div>
  </main>
  <footer class="wrap">
    <a href="#demo">↑ back to demo</a>
  </footer>
</body>
</html>`

export function landingResponse(method = 'GET') {
  return new Response(method === 'HEAD' ? null : page, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-cache',
      'Content-Security-Policy': "default-src 'self'; script-src 'self' https://static.cloudflareinsights.com; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff'
    }
  })
}
