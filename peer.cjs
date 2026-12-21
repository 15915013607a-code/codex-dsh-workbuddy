'use strict'
// Local test double. Never connects to an AI provider.
const scenario=process.argv[2]
const lines=require('node:readline').createInterface({input:process.stdin})
function emit(data){ process.stdout.write(JSON.stringify({jsonrpc:'2.0',...data})+'\n') }
function chunk(text,sessionId='local-test',sessionUpdate='agent_message_chunk'){
  emit({method:'session/update',params:{sessionId,update:{sessionUpdate,content:{type:'text',text}}}})
}
lines.on('line',line=>{
  const {method,id}=JSON.parse(line)
  const result=value=>emit({id,result:value})
  if(method==='initialize') return result({protocolVersion:1,agentInfo:{name:'LOCAL-TEST'}})
  if(method==='session/new') return result({sessionId:'local-test'})
  if(method==='session/cancel') return console.log('CANCEL_SEEN')
  if(method!=='session/prompt')return
  const done=()=>result({stopReason:'end_turn'})
  if(scenario==='empty') {chunk(' \n\t');chunk('ignored','local-test','agent_thought_chunk');return done()}
  if(scenario==='late'){
    chunk('partial')
    return setTimeout(()=>{ chunk('stale');chunk('other','unrelated');done();console.log('LATE_SENT') },160)
  }
  if(scenario==='stderr'){
    process.stderr.write('Authentication requ')
    return setTimeout(()=>{process.stderr.write('ired. Please use /login command to sign in to your account\n');process.exitCode=0;lines.close();process.stdin.pause()},30)
  }
  if(scenario==='stdout') { console.log('Authentication required. Please use /login command to sign in to your account');return done() }
  if(scenario==='json') {chunk('请先登录后再试');return done()}
  if(scenario==='wrong'){chunk('other','unrelated');return done()}
  if(scenario==='partial'){chunk('partial');return result({stopReason:'cancelled'})}
  if(scenario==='ok'){chunk('可正常讨论登录异常');return done()}
  throw Error('bad scenario')
})
