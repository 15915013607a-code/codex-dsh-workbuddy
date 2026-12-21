'use strict'
const http=require('node:http')
const fs=require('node:fs')
const path=require('node:path')
const {history}=require('./history.cjs')
const {readJobs,safe}=require('./journal.cjs')
const {createQueue}=require('./inbox.cjs')
const messages={WAITING:'已投递，未确认读取',RECEIVED_UNVERIFIED:'已收件，待验收',EXPIRED:'工单已过期',INVALID_FILE:'回执文件不完整',INVALID_TEXT:'回执内容无效',WRONG_ID:'工单号不一致',AUTH_REQUIRED:'需重新登录',EMPTY_RESULT:'未收到有效正文',IDLE:'收件箱空闲'}
function snapshot(base=__dirname){
  const jobs=readJobs(path.join(base,'协作记录'))
  const box=fs.existsSync(path.join(base,'WorkBuddy收件箱'))?createQueue(base).status():
    fs.existsSync(path.join(base,'.active.json'))?{status:'INVALID_FILE'}:{status:'IDLE'}
  let inbox=messages[box.status]||'状态未知'
  if(box.id){
    const id='WB-'+box.id
    let job=jobs.find(j=>j.id===id)
    if(!job){
      job={id,title:'WorkBuddy 复核 · '+box.id.slice(0,8),events:[],time:null}
      jobs.unshift(job)
    }
    if(!['verified','closed'].includes(job.phase)){
      let phase=box.status==='WAITING'?'sent':box.status==='RECEIVED_UNVERIFIED'?'received':box.status==='EXPIRED'?'expired':'blocked'
      if(box.status==='WAITING'&&job.events.length){
        if(['blocked','stale','plan'].includes(job.phase)){
          phase=job.phase
          inbox=phase==='plan'?'准备中，尚未确认发送':'待核对，请勿重发'
        }
      }else{
        const proof=box.receipt==='CHECK_RUN_HISTORY'?'文件时间早于截止时间，需核对独立运行记录。':box.receipt==='LATE_OR_CHANGED'?'回执迟到或已被修改，暂不采纳。':''
        job.events.push({role:phase==='received'?'W':'C',phase,label:'当前状态',body:box.answer?safe(box.answer):inbox,proof})
      }
      job.phase=phase
    }
  }
  return {inbox,jobs:[...jobs,...history(base)]}
}
const assets={'/':['index.html','text/html'],'/style.css':['style.css','text/css'],'/view.js':['view.js','text/javascript']}
function server(base=__dirname){
  return http.createServer((req,res)=>{
    const host='127.0.0.1:'+req.socket.localPort
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
    const deny=(code)=>{res.writeHead(code);res.end()}
    if(req.headers.host!==host||req.method!=='GET'||(req.headers.origin&&req.headers.origin!=='http://'+host))return deny(403)
    try{
      if(req.url==='/state'){
        if(req.headers['x-console']!=='1'||(req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin'))return deny(403)
        const data=JSON.stringify(snapshot(base))
        res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'})
        return res.end(data)
      }
      if(!Object.hasOwn(assets,req.url))return deny(404)
      const [file,type]=assets[req.url]
      const data=fs.readFileSync(path.join(__dirname,file))
      res.writeHead(200,{'Content-Type':type+'; charset=utf-8'})
      res.end(data)
    }catch{deny(503)}
  })
}
if(require.main===module){
  const port=47837, app=server()
  const url='http://127.0.0.1:'+port+'/'
  const open=()=>require('node:child_process').spawn('rundll32.exe',['url.dll,FileProtocolHandler',url],{windowsHide:true,stdio:'ignore'}).unref()
  app.on('error',async e=>{
    if(e.code==='EADDRINUSE'&&process.argv.includes('--open')){
      try{
        const res=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(2000)})
        if(res.ok&&(await res.text())===fs.readFileSync(path.join(__dirname,'index.html'),'utf8')){
          open()
          return
        }
      }catch{}
    }
    console.error(e.code,'端口被占用或无权监听。请核对已运行的控制台。')
    process.exitCode=1
  })
  app.listen(port,'127.0.0.1',()=>{
    console.log('本地协作控制台  '+url+'  关闭此窗口可停止服务')
    if(process.argv.includes('--open'))open()
  })
}
module.exports={snapshot,server}
