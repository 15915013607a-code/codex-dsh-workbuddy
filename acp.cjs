'use strict'
const { spawn } = require('node:child_process')
const { mkdtempSync, rmdirSync, existsSync } = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { createInterface } = require('node:readline')
const { once } = require('node:events')
const loginNotice = text => /^(?:\[(?:error|auth)\]\s*|error:\s*)?(?:authentication required\b|please (?:log in|sign in)\b|请先登录|未登录|请使用\s*\/login)/i.test(text.trim())
function classify(s) {
  if (/unauth|login|authentication|credential|api.?key|sign.in|授权|登录|401\b|auth.required/i.test(s)) return 'AUTH_REQUIRED'
  if (/insufficient|balance|quota|余额|额度|402\b/i.test(s)) return 'QUOTA'
  if (/EACCES|EPERM|permission denied/i.test(s)) return 'ACCESS_DENIED'
  if (/getaddrinfo|ECONN|ENOTFOUND|ETIMEDOUT|fetch failed/i.test(s)) return 'NETWORK'
  if (/not found|cannot find|unknown model|unavailable model|unsupported model/i.test(s)) return 'UNAVAILABLE'
  return 'PROVIDER_ERROR'
}
function command(target) {
  const env = {...process.env}
  for(const key of Object.keys(env))if(/TOKEN|SECRET|PASSWORD|API_KEY|PRIVATE_KEY/i.test(key))delete env[key]
  if (target === 'dsh') {
    // Same entry as the official desktop runtime/cli/bin/dsh.cmd, without a command shell.
    const home = env.DSH_HOME || (env.LOCALAPPDATA && join(env.LOCALAPPDATA, 'Programs','DeepSeek Harness'))
    if(!home || !existsSync(join(home,'DeepSeek Harness.exe')))throw Error('DSH_NOT_FOUND')
    const cli = join(home,'resources','app.asar','dsh','node_modules','@deepseek-ai','dsh-desktop-host','lib','cli.js')
    env.ELECTRON_RUN_AS_NODE = '1'
    env.DSH_PERMISSION_MODE = 'read-only'
    return [join(home,'DeepSeek Harness.exe'), ['--expose-internals',cli,'--profile','acp','--patch',join(__dirname,'text-only.yml')],env]
  }
  throw Error('UNKNOWN_TARGET')
}
class Client {
  constructor(child,cwd) {
    this.child=child
    this.cwd=cwd
    this.id=0
    this.pending=new Map()
    this.info=new Set()
    this.answer=''
    this.closed=once(child,'close').catch(()=>{})
    child.on('error',()=>this.fail('START_FAILED'))
    child.on('close',()=>this.fail('PROCESS_EXITED'))
    child.stdin.on('error',()=>this.fail('INPUT_CLOSED'))
    // Diagnostics can span writes. Keep classifications only, never print raw stderr.
    createInterface({input:child.stderr,crlfDelay:Infinity}).on('line',line=>{
      this.info.add(classify(line))
      if(loginNotice(line)) this.fail('AUTH_REQUIRED')
    })
    createInterface({input:child.stdout}).on('line',line=>{
      let m
      try {m=JSON.parse(line)} catch {
        if(loginNotice(line)) this.fail('AUTH_REQUIRED')
        return
      }
      if(!m || m.jsonrpc!=='2.0'||this.failed) return
      if(m.method) {
        if(m.id!=null) {
          this.send(m.method==='session/request_permission'
            ? {id:m.id,result:{outcome:{outcome:'cancelled'}}}
            : {id:m.id,error:{code:-32601,message:'Unsupported'}})
        }
        if(m.method==='session/update' && this.sid && m.params?.sessionId===this.sid && this.pending.get(this.id)?.method==='session/prompt') {
          const u=m.params.update
          if(u?.sessionUpdate==='agent_message_chunk' && u.content?.type==='text') this.answer+=u.content.text
          if(u?.sessionUpdate==='tool_call' || this.answer.length>16000) this.fail('UNEXPECTED_OUTPUT')
        }
        return
      }
      const op=this.pending.get(m.id)
      if (!op) return
      this.pending.delete(m.id)
      clearTimeout(op.timer)
      if(m.error) op.reject(Error(op.method+' '+m.error.code+' '+classify(JSON.stringify(m.error))))
      else op.resolve(m.result)
    })
  }
  send(body) {
    if(this.child.stdin.writable) this.child.stdin.write(JSON.stringify({jsonrpc:'2.0',...body})+'\n')
  }
  fail(code) {
    if (this.failed) return
    this.failed=code
    this.answer=''
    if(this.sid && [...this.pending.values()].some(op=>op.method==='session/prompt')) {
      this.send({method:'session/cancel',params:{sessionId:this.sid}})
    }
    for (const op of this.pending.values()) {
      clearTimeout(op.timer)
      op.reject(Error(op.method+' '+code))
    }
    this.pending.clear()
  }
  call(method,params,ms=30000) {
    if(this.failed) return Promise.reject(Error(this.failed))
    const id=++this.id
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{this.fail('TIMEOUT')},ms)
      this.pending.set(id,{method,resolve,reject,timer})
      this.send({id,method,params})
    })
  }
  async start() {
    const init=await this.call('initialize',{protocolVersion:1,clientCapabilities:{},clientInfo:{name:'codex-dsh-workbuddy',version:'1.0'}})
    if(init.protocolVersion!==1) throw Error('PROTOCOL_MISMATCH')
    this.agent=init.agentInfo?.name || init.agentInfo?.title || 'unknown'
    console.log('ACP',this.agent,init.agentInfo?.version||'', 'auth methods:',init.authMethods?.length||0)
    this.canClose=!!init.agentCapabilities?.sessionCapabilities?.close
    const s=await this.call('session/new',{cwd:this.cwd,mcpServers:[]})
    if (!s?.sessionId) throw Error('NO_SESSION')
    this.sid=s.sessionId
    this.model=s.configOptions?.find(o=>o.id==='model'||o.category==='model')
    this.selected=this.model?.currentValue??s.models?.currentModelId??'unknown'
    const choices=this.model?.options||s.models?.availableModels||[]
    this.choices=choices.flatMap(o=>o.options||[o]).map(o=>({id:o.value??o.modelId,name:o.name}))
    console.log('SESSION_READY','model:',this.selected,'choices:',this.choices.map(o=>o.name).slice(0,14))
  }
  async choose(name) {
    const match=this.choices.find(o=>o.name===name)
    if (!match?.id || !this.model) throw Error('MODEL_NOT_OFFERED')
    if(match.id!==this.selected) {
      const changed=await this.call('session/set_config_option',{sessionId:this.sid,configId:this.model.id,value:match.id})
      const current=changed.configOptions?.find(o=>o.id===this.model.id)?.currentValue
      if(current!==match.id) throw Error('MODEL_NOT_CONFIRMED')
      this.selected=current
    }
    console.log('SELECTED',name)
  }
  async prompt(text,timeout=65000) {
    if(this.pending.size) throw Error('BUSY')
    this.answer=''
    const response=await this.call('session/prompt',{sessionId:this.sid,prompt:[{type:'text',text}]},timeout)
    const result=this.answer.trim()
    this.answer=''
    if(this.failed) throw Error(this.failed)
    if(response?.stopReason!=='end_turn') throw Error('STOP_'+(response?.stopReason||'unknown'))
    if(!result) throw Error('EMPTY_RESULT')
    if(loginNotice(result)) throw Error('AUTH_REQUIRED')
    return result
  }
  async stop(){
    if(this.sid && !this.child.stdin.destroyed){
      if(this.canClose&&!this.failed) await this.call('session/close',{sessionId:this.sid},4000).catch(()=>{})
    }
    this.child.stdin.end()
    let timer
    await Promise.race([this.closed,new Promise(resolve=>{timer=setTimeout(resolve,1500)})])
    clearTimeout(timer)
    if(this.child.exitCode===null && !this.child.signalCode) this.child.kill()
    await this.closed
  }
}
async function withAgent(target,fn) {
  const [exe,args,env]=command(target)
  const cwd=mkdtempSync(join(tmpdir(),'pwm-acp-'))
  const agent=new Client(spawn(exe,args,{env,cwd,windowsHide:true,stdio:'pipe'}),cwd)
  try {
    await agent.start()
    return await fn(agent)
  } catch(e) {
    console.error(target,'FAILED',e.message,Array.from(agent.info))
    throw e
  } finally {
    await agent.stop()
    try { rmdirSync(cwd) } catch { console.warn('Temporary folder retained (not empty)') }
  }
}
module.exports={Client,withAgent,classify,loginNotice}
if(require.main===module) withAgent(process.argv[2],async()=>{}).catch(()=>{process.exitCode=1})
