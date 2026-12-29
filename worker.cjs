const fs = require('node:fs')
const path = require('node:path')
const {createHash} = require('node:crypto')
const {setTimeout: delay} = require('node:timers/promises')
const providers = require('./providers.cjs')
const platform = require('./platforms.cjs')

module.exports = async function worker(env, op, ...args) {
  const {dir,profile,file,read,save,call,check,interval,script} = env
  if(op==='discover') return console.log(JSON.stringify(providers.discover(),null,2))
  if(op==='disable') return platform.service('disable',dir,script,profile)
  if(op==='enable'){
    const [sender,names,mode='headless',cwd=process.cwd()] = args
    if(sender){
      if(!names || !['visible','headless'].includes(mode) || !fs.statSync(cwd).isDirectory())
        throw Error('enable SENDER AGENT[,AGENT] [visible|headless] [DIRECTORY]')
      const found=providers.discover()
      const agents={}
      for(const name of names.split(',')){
        if(!Object.hasOwn(found,check(name))) throw Error('Agent not installed: '+name)
        agents[name]=found[name]
      }
      save('worker.json',{senders:[check(sender)],agents,mode,cwd:path.resolve(cwd)})
    }
    read('worker.json')
    return platform.service('enable',dir,script,profile)
  }

  const job = id=>'jobs/'+check(id)
  async function execute(id){
    const base=job(id)
    const {agent,text}=read(base+'/request.json')
    const {agents,cwd}=read('worker.json')
    if(!Object.hasOwn(agents,agent)) throw Error('Disabled agent')
    fs.closeSync(fs.openSync(file(base+'/started'),'wx'))
    console.log('Collably | '+agent+' | '+id)
    console.log(text.replace(/[\x00-\x1f\x7f]/g,' '))
    let result
    try {
      const output=await providers.run(agents[agent],text,cwd)
      result={status:'completed',text:output.trim()||'Finished without output'}
    } catch(error){
      result={status:'failed',text:error.message||'Agent failed'}
    }
    save(base+'/result.json',result)
    console.log(result.status,result.text.replace(/[\x00-\x1f\x7f]/g,' '))
  }
  if(op==='execute') return execute(args[0])

  async function handle(row,settings){
    const base=job(row.id)
    const has=name=>fs.existsSync(file(base+'/'+name))
    if(has('sent')) return
    const reply=(status,text)=>call('send',{to:row.from,replyTo:row.id,status,
      text:'['+row.agent+' '+status+'] '+text.slice(0,15000)})
    if(!fs.existsSync(file(base))) fs.mkdirSync(file(base))
    if(!has('result.json')){
      if(!Object.hasOwn(settings.agents,row.agent)){
        save(base+'/result.json',{status:'failed',text:'Agent not enabled'})
      } else if(has('request.json')){
        // Never repeat a potentially destructive task after a worker restart.
        save(base+'/result.json',{status:'failed',text:'Worker interrupted. Check task before retrying.'})
      } else {
        await reply('running','Task accepted')
        save(base+'/request.json',row)
        try{
          if(settings.mode==='visible'){
            await platform.visible(dir,script,row.id)
            const deadline=Date.now()+(settings.agents[row.agent].timeoutMs||1800000)+30000
            const launchDeadline=Date.now()+30000
            while(!has('result.json')){
              if(Date.now()>deadline || (!has('started')&&Date.now()>launchDeadline)) throw Error()
              await delay(500)
            }
          } else await execute(row.id)
        }catch{
          save(base+'/result.json',{status:'failed',text:'Could not launch or finish agent'})
        }
      }
    }
    const {status,text}=read(base+'/result.json')
    await reply(status,text)
    fs.closeSync(fs.openSync(file(base+'/sent'),'w'))
  }

  async function poll(){
    const settings=read('worker.json')
    // A changed policy or credential restarts the scan so newly trusted tasks are found.
    const state=createHash('sha256').update(JSON.stringify([settings,read('client.json')])).digest('hex')
    const saved=fs.existsSync(file('poll.json')) ? read('poll.json') : null
    let after=saved?.state===state ? saved.after : 0
    for(;;){
      const rows=await call('receive',{after})
      for(const row of rows){
        if(row.agent && settings.senders.includes(row.from)) await handle(row,settings)
      }
      const last=rows.at(-1)?.seq
      if(!last) return // Private hubs return complete history without row numbers.
      after=last
      save('poll.json',{state,after})
    }
  }

  fs.mkdirSync(file('jobs'),{recursive:true,mode:0o700})
  const lock=file('worker.pid')
  if(fs.existsSync(lock)){
    const pid=Number(fs.readFileSync(lock,'utf8'))
    try {process.kill(pid,0); throw Error('Worker already running')}
    catch(error){if(error.code!=='ESRCH') throw error}
    fs.unlinkSync(lock)
  }
  fs.writeFileSync(lock,String(process.pid),{flag:'wx'})
  try{
    do{
      try {
        await poll()
      }catch(error){
        if(args[0]==='once') throw error
        console.error(error.message)
      }
      if(args[0]==='once') return
      await delay(interval())
    }while(true)
  }finally{fs.unlinkSync(lock)}
}
