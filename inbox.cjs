'use strict'
const fs=require('node:fs')
const path=require('node:path')
const {randomUUID}=require('node:crypto')
const {validate}=require('./dispatch.cjs')
const {loginNotice}=require('./acp.cjs')
const {report}=require('./journal.cjs')
const sample='PWM-03。时钟12 MHz，计数器每拍加一，0至599循环，目标35%。独立审核高电平条件 cnt <= 210，指出频率、实际高拍数、唯一错误的计数值、修正条件和修正后的高低拍数。限120字。'
function readFile(p){
  const stat=fs.lstatSync(p)
  if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1||stat.size>20000) throw Error('INVALID_FILE')
  return JSON.parse(fs.readFileSync(p,'utf8').replace(/^\uFEFF/,''))
}
function createQueue(base,now=Date.now) {
  const folder=path.join(base,'WorkBuddy收件箱')
  const ticket=path.join(base,'.active.json')
  const posted=path.join(folder,'request.json')
  fs.mkdirSync(folder,{recursive:true})
  if(fs.lstatSync(folder).isSymbolicLink()) throw Error('INVALID_FOLDER')
  const reply=id=>path.join(folder,'reply-'+id+'.json')
  function get(){
    if(!fs.existsSync(ticket))return null
    const t=readFile(ticket)
    if(typeof t.id!=='string'||!/^[a-f0-9-]{36}$/.test(t.id)||!Number.isSafeInteger(t.deadline))throw Error('INVALID_TICKET')
    return t
  }
  function submit(q,minutes=30){
    if(!Number.isInteger(minutes)||minutes<1||minutes>1440)throw Error('INVALID_TTL')
    const t={id:randomUUID(),question:validate(q),deadline:now()+minutes*60000}
    if(fs.existsSync(posted))throw Error('BUSY')
    const temp=path.join(base,t.id+'.tmp')
    fs.writeFileSync(ticket,JSON.stringify(t),{flag:'wx'})
    try {
      fs.writeFileSync(temp,JSON.stringify({id:t.id,expires:new Date(t.deadline).toISOString(),question:t.question},null,2),{flag:'wx'})
      fs.renameSync(temp,posted)
    }catch(e){fs.unlinkSync(ticket);throw e}
    return {status:'QUEUED',id:t.id,expires:new Date(t.deadline).toISOString()}
  }
  function status(){
    const t=get()
    if(!t)return {status:'IDLE'}
    const id=t.id
    const p=reply(id)
    if(!fs.existsSync(p))return {status:now()>=t.deadline?'EXPIRED':'WAITING',id}
    let data
    try{data=readFile(p)}catch{return {status:'INVALID_FILE',id}}
    if(data?.id!==id)return {status:'WRONG_ID',id}
    if(typeof data.answer!=='string'||!data.answer.trim())return {status:'EMPTY_RESULT',id}
    if(loginNotice(data.answer))return {status:'AUTH_REQUIRED',id}
    if(data.answer.length>2400||/[\x00-\x08\x0b-\x1f]/.test(data.answer))return {status:'INVALID_TEXT',id}
    if(now()>=t.deadline){
      // A local timestamp is only a hint. Never reopen an expired request or
      // release its answer automatically, even if the file looks on time.
      const st=fs.lstatSync(p)
      const latest=Math.ceil(Math.max(st.birthtimeMs,st.ctimeMs,st.mtimeMs))
      return {status:'EXPIRED',id,
        receipt:latest<t.deadline?'CHECK_RUN_HISTORY':'LATE_OR_CHANGED',
        fileTime:new Date(latest).toISOString(),deadline:new Date(t.deadline).toISOString()}
    }
    return {status:'RECEIVED_UNVERIFIED',id,answer:data.answer.trim()}
  }
  async function waitFor(id,seconds=300,pollMs=1500,watch=fs.watch){
    if(!Number.isInteger(seconds)||seconds<1||seconds>3600)throw Error('INVALID_WAIT')
    const until=Date.now()+seconds*1000
    let listener,wake
    try{
      // Subscribe before checking, and keep a timer in case the OS drops an event.
      try{
        listener=watch(folder,(_event,name)=>{
          if(!name||name==='reply-'+id+'.json')wake?.()
        })
        listener.on('error',()=>{listener.close();wake?.()})
      }catch{ /* Polling still works without filesystem notifications. */ }
      while(true){
        const state=status()
        if(state.id!==id)throw Error('WRONG_ID')
        if(!['WAITING','INVALID_FILE'].includes(state.status))return state
        const left=until-Date.now()
        if(left<=0)return state.status==='INVALID_FILE'?state:{status:'POLL_ENDED',id}
        await new Promise(resolve=>{
          wake=()=>{clearTimeout(timer);wake=null;resolve()}
          const timer=setTimeout(wake,Math.min(left,pollMs))
        })
      }
    }finally{listener?.close()}
  }
  function finish(id,keepReceipt=false){
    const t=get()
    if(!t||id!==t.id)throw Error('WRONG_ID')
    if(fs.existsSync(posted)){
      if(readFile(posted).id!==id) throw Error('WRONG_ID')
      fs.unlinkSync(posted)
    }
    if(!keepReceipt && fs.existsSync(reply(id))){
      const item=fs.lstatSync(reply(id))
      if(!item.isFile()||item.isSymbolicLink())throw Error('INVALID_FILE')
      fs.renameSync(reply(id),path.join(base,'receipt-'+id+'.json'))
    }
    fs.unlinkSync(ticket)
    return {status:'CLOSED',id}
  }
  // Never trust a question supplied by the shared folder alone.
  function pending(id){
    const state=status()
    if(state.id!==id||state.status!=='WAITING')throw Error('NOT_WAITING')
    const t=get(),r=readFile(posted)
    if(t.id!==id||r.id!==id||r.expires!==new Date(t.deadline).toISOString()||
      r.question!==validate(t.question)||now()>=t.deadline)throw Error('ORDER_CHANGED')
    return t
  }
  return {submit,status,waitFor,finish,folder,pending}
}
module.exports={createQueue,sample,readFile}
async function main(){
  try{
    const q=createQueue(__dirname)
    const [op,arg]=process.argv.slice(2)
    let result
    if(op==='sample')result=q.submit(sample,Number(arg||30))
    else if(op==='post')result=q.submit(fs.readFileSync(0,'utf8').trim(),Number(arg||30))
    else if(op==='status')result=q.status()
    else if(op==='wait')result=await q.waitFor(arg,Number(process.argv[4]||300))
    else if(op==='finish'){
      const before=q.status()
      result=q.finish(arg,process.argv[4]==='--keep-receipt')
      if(before.status==='RECEIVED_UNVERIFIED')report('WB-'+result.id,{role:'W',phase:'received',body:'关闭前发现同编号非空回执，来源与结论需独立核对。'})
    }
    else throw Error('USAGE: sample | post | status | wait ID [seconds] | finish ID')
    if(result.status==='QUEUED')report('WB-'+result.id,{role:'C',phase:'sent',title:'WorkBuddy 复核 · '+result.id.slice(0,8),body:'工单已写入本地收件箱，尚未确认 WorkBuddy 已读取。'})
    if(result.status==='CLOSED')report('WB-'+result.id,{role:'C',phase:'closed',body:'本地工单已关闭。关闭本身不代表验收通过。'})
    console.log(JSON.stringify(result))
    if(!['IDLE','WAITING','QUEUED','CLOSED','RECEIVED_UNVERIFIED'].includes(result.status))process.exitCode=1
  }catch(e){console.error(e.code||e.message);process.exitCode=1}
}
if(require.main===module)main()
