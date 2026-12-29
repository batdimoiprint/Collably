// Apply the saved palette before the first paint, even on a slow connection.
const root = document.documentElement
try {
  const saved = localStorage.getItem('collably-palette')
  if (['cobalt', 'paper', 'night'].includes(saved)) root.dataset.theme = saved
} catch { /* Storage is optional. */ }

function setupThemes() {
  const button = document.querySelector('.theme')
  const options = document.getElementById('themes')
  const palettes = options.querySelectorAll('button')

  function update() {
    for (const item of palettes) {
      item.setAttribute('aria-pressed', item.dataset.palette === (root.dataset.theme || 'orange'))
    }
    document.querySelector('meta[name="theme-color"]').content = getComputedStyle(root).getPropertyValue('--bg').trim()
  }

  function toggle(open) {
    options.hidden = !open
    button.setAttribute('aria-expanded', open)
    if (open) options.querySelector('[aria-pressed=true]').focus()
  }

  button.addEventListener('click', () => toggle(options.hidden))
  for (const item of palettes) {
    item.addEventListener('click', () => {
      root.dataset.theme = item.dataset.palette
      try { localStorage.setItem('collably-palette', item.dataset.palette) } catch { /* Session only. */ }
      update()
      toggle(false)
      button.focus()
    })
  }
  function dismiss(event) {
    if (!options.hidden && !options.contains(event.target) && !button.contains(event.target)) toggle(false)
  }
  document.addEventListener('click', dismiss)
  document.addEventListener('focusin', dismiss)
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !options.hidden) {
      toggle(false)
      button.focus()
    }
  })
  update()
}

function setupHealth() {
  const health = document.querySelector('.health')
  const label = health.querySelector('[role="status"]')
  let checking = false

  async function checkHealth() {
    if (document.hidden || checking) return
    checking = true
    let online = false
    try {
      const response = await fetch('/health', { cache: 'no-store', signal: AbortSignal.timeout(6000) })
      const body = response.ok && await response.json()
      online = body?.service === 'Collably' && body?.status === 'ok'
    } catch { /* A network failure also makes the hub unreachable. */ }
    checking = false
    const state = online ? 'online' : 'offline'
    if (health.dataset.state === state) return
    health.dataset.state = state
    label.textContent = online ? 'hub online' : 'hub offline'
  }

  label.textContent = 'checking hub'
  checkHealth()
  setInterval(checkHealth, 60000)
  document.addEventListener('visibilitychange', checkHealth)
  window.addEventListener('online', checkHealth)
}

function setupDemo() {
  const strip = document.querySelector('.strip')
  const tabs = [...strip.querySelectorAll('[role="tab"]')]
  const panels = tabs.map(tab => document.getElementById(tab.getAttribute('aria-controls')))
  const packet = document.querySelector('.packet')
  const payload = document.querySelector('.payload')
  const replay = document.querySelector('.replay')
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
  let active = 0
  let animations = []

  function stop() {
    for (const animation of animations) animation.cancel()
    animations = []
  }

  function play() {
    stop()
    if (reducedMotion.matches) return
    const panel = panels[active]
    const completed = panel.querySelector('.completed')
    // Move a single square along the 100-unit wire. Task replies travel back.
    const route = [{strokeDashoffset: '2'}, {strokeDashoffset: '-100'}]
    const show = (node, delay) => animations.push(node.animate(
      [{opacity: 0}, {opacity: 1}], {duration: 140, delay, easing: 'steps(4)', fill: 'backwards'}
    ))
    animations.push(packet.animate(route, {duration: 1100, easing: 'steps(60)'}))
    show(payload, 970)
    show(panel.querySelector('.result'), 1100)
    if (completed) {
      animations.push(packet.animate(route, {duration: 960, delay: 1280, direction: 'reverse', easing: 'steps(60)'}))
      show(completed, 2190)
    }
  }

  function select(index) {
    active = index
    tabs.forEach((tab, i) => {
      tab.setAttribute('aria-selected', i === index)
      tab.tabIndex = i === index ? 0 : -1
      panels[i].inert = i !== index
    })
    payload.setAttribute('href', '/devices.svg#' + panels[index].id)
    play()
  }

  tabs.forEach((tab, i) => {
    const panel = panels[i]
    panel.setAttribute('role', 'tabpanel')
    panel.setAttribute('aria-labelledby', tab.id)
    panel.querySelector('.fallback').hidden = true
    tab.addEventListener('click', () => select(i))
    tab.addEventListener('keydown', event => {
      const index = {
        ArrowRight: (i + 1) % tabs.length, ArrowLeft: (i + tabs.length - 1) % tabs.length,
        Home: 0, End: tabs.length - 1
      }[event.key]
      if (index === undefined) return
      event.preventDefault()
      tabs[index].focus()
      select(index)
    })
  })
  document.addEventListener('keydown', event => {
    if (event.metaKey || event.ctrlKey || event.altKey || event.repeat || !/^[1-3]$/.test(event.key)) return
    if (strip.getBoundingClientRect().bottom > 0) {
      const tab = tabs[Number(event.key) - 1]
      tab.focus({preventScroll: true})
      tab.click()
    }
  })
  replay.addEventListener('click', play)
  reducedMotion.addEventListener('change', stop)
  strip.hidden = false
  document.querySelector('.utilities').hidden = false
  select(0)
}

function setupCopy(button) {
  const code = button.previousElementSibling
  const feedback = button.nextElementSibling
  button.hidden = false
  let timer
  button.addEventListener('click', async () => {
    clearTimeout(timer)
    try {
      await navigator.clipboard.writeText(code.textContent)
      feedback.textContent = '✓ copied'
    } catch {
      getSelection()?.selectAllChildren(code)
      feedback.textContent = 'Selected. Copy manually.'
    }
    timer = setTimeout(() => { feedback.textContent = '' }, 2200)
  })
}

document.addEventListener('DOMContentLoaded', () => {
  setupThemes()
  setupHealth()
  setupDemo()
  document.querySelectorAll('.copy').forEach(setupCopy)
})
