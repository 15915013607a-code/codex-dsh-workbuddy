'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const {join}=require('node:path')
const {tmpdir}=require('node:os')
const {spawn}=require('node:child_process')
const {createWake}=require('./wake.cjs')
const {emit}=require('./journal.cjs')
const {snapshot}=require('./console.cjs')
const root='https://www.workbuddy.cn/openapi/v2/localassistant'
function fixture(t){
  const base=fs.mkdtempSync(join(tmpdir(),'on-demand-'))
  t.after(()=>fs.rmSync(base,{recursive:true,force:true}))
  let clock=Date.now()
  const advance=ms=>{clock+=ms}
  const calls=[]
  const server={online:true,history:[],timeout:false}
  async function request(url,options){
    calls.push([url,options.method])
    assert.equal(options.redirect,'error')
    assert.equal(options.headers.Authorization,'Bearer local-mock')
    let data
    if(options.method==='POST'){
      assert.equal(url,root+'/message')
      const body=JSON.parse(options.body)
      assert.equal(body.msg_type,'text')
      assert.match(body.content,/测试题/)
      if(server.timeout)throw Error('lost confirmation')
      data={message_id:'test/42'}
    }else if(url===root)data={online:server.online}
    else{
      assert.equal(url,root+'/message?message_id=test%2F42')
      data={messages:server.history}
    }
    return {ok:true,json:async()=>({code:0,data})}
  }
  const make=()=>createWake(base,{now:()=>clock,pause:advance,request,token:'local-mock',
    log:(id,phase,body)=>emit('WB-'+id,{role:'C',phase,body},join(base,'协作记录'))})
  const w=make()
  return {base,make,w,q:w.queue,calls,server,advance,posts:()=>calls.filter(c=>c[1]==='POST').length}
}
const message=(id,extra={})=>({role:'assistant',msg_type:'text',content:['['+id+'] 返回文本'],...extra})
test('空闲反复检查、非法题面、读取控制台均不请求腾讯',async t=>{
  const {w,calls,base}=fixture(t)
  for(let i=0;i<100;i++){
    assert.equal((await w.dispatch(undefined,'api')).status,'IDLE')
    snapshot(base)
  }
  await assert.rejects(w.post('password=example','api'),/REDACT_FIRST/)
  assert.equal(calls.length,0)
})
test('没有授权不建立 API 工单，不自动切换客户端',async t=>{
  const {base}=fixture(t)
  const w=createWake(base)
  await assert.rejects(w.post('测试题','api'),/AUTH_REQUIRED/)
  assert.equal(w.queue.status().status,'IDLE')
})
test('模拟官方协议，离线仅查在线状态，不发消息',async t=>{
  const {w,server,calls,posts}=fixture(t)
  server.online=false
  await assert.rejects(w.post('测试题','api'),/OFFLINE/)
  assert.equal(calls.length,1)
  assert.equal(posts(),0)
})
test('工单过期、被改写或已有回执时无网络请求',async t=>{
  const {q,w,calls,advance}=fixture(t)
  const {id}=q.submit('测试题',1)
  const file=join(q.folder,'request.json')
  const record=JSON.parse(fs.readFileSync(file))
  fs.writeFileSync(file,JSON.stringify({...record,question:'改写'}))
  await assert.rejects(w.dispatch(id,'api'),/ORDER_CHANGED/)
  fs.writeFileSync(file,JSON.stringify(record))
  fs.writeFileSync(join(q.folder,'reply-'+id+'.json'),JSON.stringify({id,answer:'已有'}))
  assert.equal((await w.dispatch(id,'api')).status,'RECEIVED_UNVERIFIED')
  advance(61000)
  assert.equal((await w.dispatch(id,'api')).status,'EXPIRED')
  assert.equal(calls.length,0)
})
test('两个独立 Node 进程并发领取同一工单，仅一个能拿到待发题面',async t=>{
  const {base,q}=fixture(t)
  const {id}=q.submit('测试题')
  const childCode="require(process.argv[1]).createWake(process.argv[2]).dispatch(process.argv[3],'desktop').then(r=>console.log(r.status)).catch(e=>{console.error(e.message);process.exitCode=1})"
  const take=()=>new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,['-e',childCode,require.resolve('./wake.cjs'),base,id],{windowsHide:true})
    let data=''
    child.on('error',reject)
    child.stdout.on('data',b=>data+=b)
    child.stderr.on('data',b=>data+=b)
    child.on('close',code=>code?reject(Error('child failed '+data)):resolve(data.trim()))
  })
  assert.deepEqual((await Promise.all([take(),take()])).sort(),['ALREADY_CLAIMED','DESKTOP_READY'])
})
test('桌面须一次放行、核对提交、匹配完整编号才收件，不能自动验收',async t=>{
  const {w,base,calls,make}=fixture(t)
  const {id,status,content}=await w.post('测试题','desktop')
  assert.equal(status,'DESKTOP_READY')
  assert.ok(content.includes(id))
  assert.equal(snapshot(base).jobs[0].phase,'plan')
  assert.throws(()=>w.sent(id),/NOT_ARMED/)
  assert.equal(w.arm(id).status,'SEND_ONCE')
  assert.throws(()=>make().arm(id),/ALREADY_CLAIMED/)
  assert.throws(()=>w.capture(id,'['+id+'] 内容'),/NOT_SUBMITTED/)
  w.sent(id)
  assert.equal(snapshot(base).jobs[0].phase,'sent')
  for(const text of ['[wrong] 答案','['+id+'] ','['+id+'] 请先登录'])assert.throws(()=>w.capture(id,text))
  assert.equal(w.capture(id,'['+id+'] 正确回执').status,'RECEIVED_UNVERIFIED')
  assert.equal(snapshot(base).jobs[0].phase,'received')
  assert.throws(()=>w.capture(id,'['+id+'] 重复'),/NOT_WAITING/)
  assert.equal(calls.length,0)
})
test('锁定后内部记录与外部工单同时变化也不放行',async t=>{
  const {w,base,q}=fixture(t)
  const {id}=await w.post('测试题','desktop')
  for(const file of [join(base,'.active.json'),join(q.folder,'request.json')])
    fs.writeFileSync(file,JSON.stringify({...JSON.parse(fs.readFileSync(file)),question:'新问题'}))
  assert.throws(()=>w.arm(id),/ORDER_CHANGED/)
})
test('模拟两个接口请求同时通过在线检查，仍只提交一次',async t=>{
  const {w,q,make,server,posts}=fixture(t)
  const {id}=q.submit('测试题')
  server.history=[message(id)]
  const results=await Promise.all([w.dispatch(id,'api'),make().dispatch(id,'api')])
  assert.deepEqual(results.map(x=>x.status).sort(),['ALREADY_CLAIMED','RECEIVED_UNVERIFIED'])
  assert.equal(posts(),1)
})
test('模拟已发送但确认丢失，重启与跨通道重试均不重复发送',async t=>{
  const {q,w,server,posts,make}=fixture(t)
  const {id}=q.submit('测试题')
  server.timeout=true
  await assert.rejects(w.dispatch(id,'api'),/DELIVERY_UNCERTAIN/)
  for(const mode of ['api','desktop'])assert.equal((await make().dispatch(id,mode)).status,'ALREADY_CLAIMED')
  assert.equal(posts(),1)
})
test('模拟官方增量查询，跳过错号、用户原文和非文本，发现匹配后即停',async t=>{
  const {q,w,server,posts,calls}=fixture(t)
  const {id}=q.submit('测试题')
  server.history=[message('wrong'),message(id,{role:'user'}),message(id,{msg_type:'image'}),message(id)]
  const actual=await w.dispatch(id,'api')
  assert.equal(actual.answer,'返回文本')
  assert.equal(actual.status,'RECEIVED_UNVERIFIED')
  assert.equal(posts(),1)
  assert.equal(calls.length,3)
})
test('模拟等待结束后仅恢复查询，不发第二条，不代答授权',async t=>{
  const {q,w,server,posts,make}=fixture(t)
  const {id}=q.submit('测试题')
  assert.equal((await w.dispatch(id,'api')).status,'POLL_ENDED')
  server.history=[message(id,{msg_type:'permission'})]
  await assert.rejects(make().collect(id),/PERMISSION_PENDING/)
  server.history=[message(id)]
  assert.equal((await make().collect(id)).status,'RECEIVED_UNVERIFIED')
  assert.equal(posts(),1)
})
