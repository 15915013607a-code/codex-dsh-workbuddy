'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {spawn}=require('node:child_process')
const {join}=require('node:path')
const {Client}=require('./acp.cjs')
function scenario(name,kind,check) {
  test(name,{timeout:6500},async()=>{
    const p=spawn(process.execPath,[join(__dirname,'peer.cjs'),kind],{windowsHide:true,stdio:'pipe'})
    const c=new Client(p,__dirname)
    let out=''
    p.stdout.on('data',x=>{out+=x})
    try {
      await c.start()
      await check(c,()=>out)
    } finally {
      await c.stop()
      assert.ok(p.exitCode!==null || p.signalCode)
      if(kind==='stderr') assert.equal(p.exitCode,0)
      if(kind==='late') assert.match(out,/CANCEL_SEEN/)
    }
  })
}
scenario('空白和非答案事件不能算交付','empty',async c=>assert.rejects(c.prompt('test'),/EMPTY_RESULT/))
scenario('超时后真的收到迟到文本和结束包，仍拒绝并取消','late',async (c,log)=>{
  await assert.rejects(c.prompt('test',60),/TIMEOUT/)
  await new Promise(r=>setTimeout(r,300))
  assert.match(log(),/LATE_SENT/)
  assert.equal(c.failed,'TIMEOUT')
  assert.equal(c.pending.size,0)
  assert.equal(c.answer,'')
  await assert.rejects(c.prompt('retry'),/TIMEOUT/)
})
for(const kind of ['stderr','stdout','json']){
  scenario('登录拦截 '+kind,kind,async c=>assert.rejects(c.prompt('test'),/AUTH_REQUIRED/))
}
scenario('其他会话的回答不算本轮结果','wrong',async c=>assert.rejects(c.prompt('test'),/EMPTY_RESULT/))
scenario('中止时拒收半句','partial',async c=>assert.rejects(c.prompt('test'),/STOP_cancelled/))
scenario('正常讨论登录问题不能被误拦截','ok',async c=>assert.equal(await c.prompt('test'),'可正常讨论登录异常'))
