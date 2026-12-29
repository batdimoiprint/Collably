const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const {spawn, execFileSync} = require('node:child_process')
const {once} = require('node:events')

const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
const psQuote = value => "'" + value.replaceAll("'", "''") + "'"
const encode = text => Buffer.from(text, 'utf16le').toString('base64')
const psArgs = text => ['-NoProfile', '-NonInteractive', '-EncodedCommand', encode(text)]
const psCommand = (dir, script, args) => `$env:COLLAB_HOME=${psQuote(dir)}
& ${psQuote(process.execPath)} ${psQuote(script)} ${args}
exit $LASTEXITCODE`

function windowsService(enable, dir, script, suffix) {
  const worker = encode(psCommand(dir, script, 'worker'))
  const command = enable ? `
$action = New-ScheduledTaskAction -Execute ${psQuote(powershell)} -Argument '-NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand ${worker}'
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 100 -RestartInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskName $name -Action $action -Principal $principal -Trigger $trigger -Settings $settings -Force | Out-Null
Start-ScheduledTask -TaskName $name` : `
if ($old) { Unregister-ScheduledTask -TaskName $name -Confirm:$false }`
  execFileSync(powershell, psArgs(`
$ErrorActionPreference='Stop'
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$user = $identity.Name
$name = 'Collably-Worker-' + $identity.User.Value + ${psQuote(suffix)}
$old = Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
if ($old -and $old.State -eq 'Running') { Stop-ScheduledTask -TaskName $name }
${command}`), {windowsHide:true})
}

function linuxService(enable, dir, script, suffix) {
  const systemctl = (...args) => execFileSync('systemctl', ['--user', ...args])
  const folder = path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'systemd', 'user')
  const name = 'collably-worker'+suffix+'.service'
  const unit = path.join(folder, name)
  if (enable) {
    const quote = s => JSON.stringify(s.replaceAll('%','%%'))
    fs.mkdirSync(folder, {recursive:true})
    fs.writeFileSync(unit, `[Unit]
Description=Collably agent worker
[Service]
Environment=${quote('COLLAB_HOME='+dir)}
Environment=${quote('PATH='+process.env.PATH)}
ExecStart=:${quote(process.execPath)} ${quote(script)} worker
Restart=on-failure
RestartSec=5
[Install]
WantedBy=default.target
`, {mode:0o600})
    systemctl('daemon-reload')
    systemctl('enable', name)
    systemctl('restart', name)
  } else if (fs.existsSync(unit)) {
    systemctl('disable', '--now', name)
    fs.unlinkSync(unit)
    systemctl('daemon-reload')
  }
}

function terminal() {
  const choices = ['kitty','foot','alacritty','gnome-terminal','konsole','x-terminal-emulator','xterm']
  for (const name of choices) {
    for (const folder of process.env.PATH.split(':').filter(path.isAbsolute)) {
      const exe = path.join(folder, name)
      try { fs.accessSync(exe, fs.constants.X_OK) } catch { continue }
      if (name==='gnome-terminal') return [exe,'--']
      return ['foot','kitty'].includes(name) ? [exe] : [exe,'-e']
    }
  }
  throw Error('Visible mode requires a supported terminal emulator')
}

const platforms = {
  win32: {
    service:windowsService,
    launch(dir,script,id) {
      const command = encode(psCommand(dir,script,`execute ${psQuote(id)}
Start-Sleep -Seconds 10`))
      return [powershell, ...psArgs(`Start-Process -ErrorAction Stop -FilePath ${psQuote(powershell)} -WindowStyle Normal -ArgumentList '-NoProfile -EncodedCommand ${command}'`)]
    }
  },
  linux: {
    service:linuxService,
    launch(dir,script,id) {
      return [...terminal(), '/bin/sh','-c','"$@"; sleep 10','collably',process.execPath,script,'execute',id]
    }
  }
}
function platform() {
  if (!platforms[process.platform]) throw Error('Unsupported platform: '+process.platform)
  return platforms[process.platform]
}

exports.service = (action,dir,script,profile) => {
  if (!['enable','disable'].includes(action)) throw Error('Expected enable or disable')
  platform().service(action==='enable',path.resolve(dir),path.resolve(script),profile ? '-'+profile : '')
}

exports.visible = async (dir,script,id) => {
  const home = path.resolve(dir)
  const [command,...args] = platform().launch(home,path.resolve(script),id)
  if (process.platform==='win32') {
    execFileSync(command,args,{windowsHide:true})
    return
  }
  const child = spawn(command,args,{detached:true,stdio:'ignore',env:{...process.env,COLLAB_HOME:home}})
  await once(child,'spawn')
  child.unref()
}
