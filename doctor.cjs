'use strict'
const {existsSync}=require('node:fs')
const {join}=require('node:path')
const {createServer}=require('node:net')
function show(ok,item,required=false){
  console.log(ok?'[通过]':required?'[待处理]':'[可选]',item)
  if(!ok&&required)process.exitCode=1
}
show(Number(process.versions.node.split('.')[0])>=24,'Node.js 24+，当前 '+process.version,true)
for(const file of ['index.html','style.css','view.js','history.cjs','console.cjs','text-only.yml','verify-pwm.cjs'])
  show(existsSync(join(__dirname,file)),file,true)
const home=process.env.DSH_HOME||join(process.env.LOCALAPPDATA||'','Programs','DeepSeek Harness')
show(existsSync(join(home,'DeepSeek Harness.exe')),'DSH 默认或自定义安装位置')
show(existsSync(join(process.env.ProgramFiles||'','WorkBuddy','WorkBuddy.exe')),'WorkBuddy 默认安装位置')
console.log('只检查文件和本机端口，不检测登录或调用模型。')
const server=createServer()
server.on('error',()=>show(false,'127.0.0.1:47837 无法监听，先检查协作台是否已启动。',true))
server.listen(47837,'127.0.0.1',()=>{show(true,'127.0.0.1:47837 可监听');server.close()})
