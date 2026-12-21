'use strict'
// Only purpose-written summaries and lifecycle events are retained. No raw agent streams.
const fs=require('node:fs')
const path=require('node:path')
const {randomUUID}=require('node:crypto')
const journalFolder=path.join(__dirname,'协作记录')
const phases=['plan','sent','received','review','revise','blocked','verified','closed']
function safe(s,n=650){
  if(typeof s!=='string')return ''
  if(/(?:[a-z]:[\\/]|\\\\|https?:\/\/|\/(?:home|users|etc)\/|[\w.+-]+@[\w.-]+\.|sk-[a-z0-9_-]{10,}|bearer\s|-----BEGIN |(?:password|token|api[_-]?key|密钥|密码)\s*[=:：])/i.test(s))
    return '内容已隐藏，请在原任务中核对。'
  return s.replace(/[\x00-\x08\x0b-\x1f]/g,'').trim().slice(0,n)
}
function emit(id,ev,base=journalFolder){
  if(typeof id!=='string'||!/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(id)||/^(PWM-01|PWM-03|CON|PRN|AUX|NUL|COM\d|LPT\d)$/i.test(id)||!phases.includes(ev.phase)||!['C','D','W'].includes(ev.role))throw Error('INVALID_EVENT')
  const body=safe(ev.body), proof=safe(ev.proof,300)
  if(!body||(['verified','closed'].includes(ev.phase)&&ev.role!=='C')||
    (ev.phase==='verified'&&(!proof||proof.startsWith('内容已隐藏'))))throw Error('EVIDENCE_REQUIRED')
  const event={id,uid:randomUUID(),time:Date.now(),role:ev.role,phase:ev.phase,model:safe(ev.model,75),body,proof,title:safe(ev.title,80)}
  fs.mkdirSync(base,{recursive:true})
  if(fs.lstatSync(base).isSymbolicLink())throw Error('INVALID_DIRECTORY')
  const dest=path.join(base,id+'.jsonl')
  if(fs.existsSync(dest)){
    const st=fs.lstatSync(dest)
    if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1||st.size>1e6)throw Error('INVALID_LOG')
    const last=JSON.parse(fs.readFileSync(dest,'utf8').trim().split('\n').at(-1))
    if(last.id!==id)throw Error('INVALID_LOG')
    if(['verified','closed'].includes(last.phase))throw Error('FINALIZED')
  }
  fs.appendFileSync(dest,JSON.stringify(event)+'\n')
  return id
}
function report(id,ev){
  try{emit(id,ev)}catch(e){
    if(e.message!=='FINALIZED')console.error('控制台未记录此次变化，原任务继续。')
  }
}
function readJobs(base=journalFolder,now=Date.now()){
  if(!fs.existsSync(base))return []
  if(fs.lstatSync(base).isSymbolicLink())throw Error('INVALID_DIRECTORY')
  return fs.readdirSync(base).filter(n=>/^[a-z0-9][a-z0-9_-]{0,63}\.jsonl$/i.test(n)).map(n=>{
    const file=path.join(base,n),stat=fs.lstatSync(file)
    if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1||stat.size>1e6)throw Error('INVALID_LOG')
    const id=n.slice(0,-6)
    const seen=new Set()
    const events=fs.readFileSync(file,'utf8').trim().split('\n').map(line=>JSON.parse(line)).filter(e=>{
      if(e.id!==id||!e.uid||!Number.isFinite(e.time)||!phases.includes(e.phase)||!['C','D','W'].includes(e.role))throw Error('INVALID_LOG')
      if(seen.has(e.uid))return false
      seen.add(e.uid)
      return true
    }).map(e=>({role:e.role,phase:e.phase,time:e.time,body:safe(e.body),model:safe(e.model,75),proof:safe(e.proof,300),title:safe(e.title,80)}))
    const last=events.at(-1)
    if(events.some((e,i)=>['verified','closed'].includes(e.phase)&&
      (i!==events.length-1||e.role!=='C'||(e.phase==='verified'&&(!e.proof||e.proof.startsWith('内容已隐藏'))))))throw Error('INVALID_LOG')
    const stale=['sent','revise','plan'].includes(last.phase)&&now-last.time>(id.startsWith('DSH-')?120000:1800000)
    return {id,title:events[0].title||id,phase:stale?'stale':last.phase,time:last.time,events}
  }).sort((a,b)=>b.time-a.time)
}
module.exports={emit,report,readJobs,safe}
if(require.main===module){
  try{console.log(emit(process.argv[2],JSON.parse(fs.readFileSync(0,'utf8'))))}
  catch(e){console.error('无法写入事件',e instanceof SyntaxError?'INVALID_JSON':e.code||e.message.slice(0,60));process.exitCode=1}
}
