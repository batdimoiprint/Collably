const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {spawn, spawnSync} = require('node:child_process')
const {stripVTControlCharacters} = require('node:util')
const windows = process.platform === 'win32'

function entries(dir) {
  try { return fs.readdirSync(dir,{withFileTypes:true}) }
  catch { return [] }
}

// Discover candidates only. The receiver's explicit allowlist decides which may run.
function discover() {
  const home = os.homedir()
  const dirs = [path.join(home,'.local','bin'), path.dirname(process.execPath)]
  if(windows && process.env.APPDATA) dirs.push(path.join(process.env.APPDATA,'npm'))
  dirs.push(...(process.env.PATH || '').split(path.delimiter))
  const found = {}
  for(const dir of new Set(dirs.filter(d=>path.isAbsolute(d)))){
    for(const file of entries(dir)){
      const name = windows ? file.name.toLowerCase().replace(/\.(exe|cmd|bat)$/,'') : file.name
      if(windows && name===file.name.toLowerCase()) continue
      const match = /^(claude|codex|gemini)(?:-[a-z0-9][a-z0-9_-]*)?$/.exec(name)
      if(!match || found[name] || /-(desktop(-unofficial)?|proxy|linux-sandbox)$/.test(name)) continue
      let executable = path.join(dir,file.name)
      try {
        if(dir.includes('fnm_multishells')) executable=path.join(fs.realpathSync(dir),file.name)
        if(!fs.statSync(executable).isFile()) continue
        fs.accessSync(executable,fs.constants.X_OK)
      } catch { continue }
      found[name]={provider:match[1],executable}
    }
  }
  for(const entry of entries(home)){
    const match = /^\.(claude|codex)-[a-zA-Z0-9_-]+$/.exec(entry.name)
    if(!match || !entry.isDirectory() || !found[match[1]]) continue
    found[entry.name.slice(1)] ??= {...found[match[1]],profileDir:path.join(home,entry.name)}
  }
  return found
}

function command(adapter){
  const {provider,executable,args=[],unrestricted=false}=adapter
  if(typeof executable!=='string' || !path.isAbsolute(executable) ||
     !Array.isArray(args) || !args.every(arg=>typeof arg==='string') ||
     typeof unrestricted!=='boolean') throw Error('Invalid adapter configuration')
  const flags=[...args]
  switch(provider){
    case 'claude':
      flags.push('-p','--output-format','text')
      if(unrestricted) flags.push('--dangerously-skip-permissions')
      break
    case 'codex':
      flags.push('exec','--skip-git-repo-check','--color','never')
      if(unrestricted) flags.push('--dangerously-bypass-approvals-and-sandbox')
      flags.push('-')
      break
    case 'gemini':
      flags.push('-p','Follow the task provided on stdin.','-o','text')
      if(unrestricted) flags.push('--yolo')
      break
    case 'custom': break
    default: throw Error('Unknown provider')
  }
  if(windows && /\.(cmd|bat)$/i.test(executable)){
    // cmd.exe batch shims forward fixed arguments with %*. Never interpolate a task here.
    const parts=[executable,...flags]
    if(parts.some(s=>/["%!&|<>^\r\n]/.test(s))) throw Error('Unsupported batch adapter argument')
    const line=parts.map(s=>'"'+s+'"').join(' ')
    return [process.env.ComSpec || 'cmd.exe',['/d','/s','/c','"'+line+'"'],true]
  }
  return [executable,flags,false]
}

async function run(adapter,text,cwd){
  const [program,args,windowsVerbatimArguments]=command(adapter)
  const env={...process.env}
  if(adapter.profileDir){
    if(adapter.provider==='claude') env.CLAUDE_CONFIG_DIR=adapter.profileDir
    else if(adapter.provider==='codex') env.CODEX_HOME=adapter.profileDir
  }
  const timeout=adapter.timeoutMs ?? 600000
  if(!Number.isInteger(timeout) || timeout<1 || timeout>3600000) throw Error('Invalid adapter timeout')
  return new Promise((resolve,reject)=>{
    let child
    try {
      child=spawn(program,args,{cwd,env,windowsVerbatimArguments,windowsHide:true,
        detached:!windows,stdio:['pipe','pipe','ignore']})
    } catch { return reject(Error('Could not launch agent')) }
    const output=[]
    let size=0, failure
    function stop(reason){
      if(failure) return
      failure=reason
      if(windows && child.pid){
        spawnSync('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,timeout:5000,stdio:'ignore'})
      } else if(child.pid){
        try { process.kill(-child.pid,'SIGKILL') } catch {}
      }
      child.kill('SIGKILL')
      child.stdout.destroy()
      child.stdin.destroy()
    }
    const timer=setTimeout(()=>stop('Agent timed out'),timeout)
    child.stdout.on('data',chunk=>{
      size+=chunk.length
      if(size>1024*1024) stop('Agent output too large')
      else output.push(chunk)
    })
    child.stdin.on('error',()=>{}) // Agent may exit before reading stdin.
    child.on('error',()=>{clearTimeout(timer);reject(Error('Could not launch agent'))})
    child.on('close',code=>{
      clearTimeout(timer)
      if(failure) return reject(Error(failure))
      if(code!==0) return reject(Error('Agent failed (exit '+code+')'))
      const result=stripVTControlCharacters(Buffer.concat(output).toString()).trim()
      if(!result) return reject(Error('Agent returned no output'))
      resolve(result)
    })
    child.stdin.end(text+'\n')
  })
}
module.exports={discover,run}
