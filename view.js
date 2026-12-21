'use strict'
const $=id=>document.getElementById(id)
const names={C:'Codex',D:'DSH',W:'WorkBuddy'}
const phases={plan:'已安排',sent:'已投递',received:'待验收',review:'复核意见',revise:'补交要求',verified:'已验收',blocked:'受阻',expired:'已过期',closed:'已关闭',stale:'待核实'}
const step={...phases,received:'已返回',verified:'验收通过'}
const escapeText=s=>String(s??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]))
const e=escapeText
const time=t=>new Date(t).toLocaleTimeString('zh-CN',{hour12:false})
const date=t=>new Date(t).toLocaleDateString('zh-CN')
const badge=(phase,caption)=>'<span class="badge '+e(phase)+'">'+e(caption??phases[phase])+'</span>'
let state={jobs:[]},selected=location.hash.slice(1),filter='all',last='',loading=false,live=false
function list(){
  const q=$('query').value.trim().toLowerCase()
  const found=state.jobs.filter(j=>[j.id,j.title,...j.events.flatMap(a=>[a.body,a.model,a.proof,names[a.role]])].join(' ').toLowerCase().includes(q))
  const groups=[['需跟进',found.filter(j=>!j.archive&&!['verified','closed'].includes(j.phase))],['已结束',found.filter(j=>!j.archive&&['verified','closed'].includes(j.phase))],['离线示例',found.filter(j=>j.archive)]]
  if(!found.some(j=>j.id===selected)){selected=groups.flatMap(g=>g[1])[0]?.id||'';filter='all'}
  $('jobs').innerHTML=groups.map(([title,items])=>'<h3>'+title+'<span>'+items.length+'</span></h3>'+(items.length?items.map(j=>'<button data-job="'+e(j.id)+'" aria-current="'+(selected===j.id)+'"><span>'+e(j.id.length>16?j.id.slice(0,12)+'…':j.id)+'<em>'+e(phases[j.phase])+'</em></span><b>'+e(j.title)+'</b></button>').join(''):'<p>暂无任务</p>')).join('')
}
function render(){
  const current=state.jobs.find(j=>j.id===selected)
  const root=$('detail')
  if(!current){root.innerHTML='<p class="empty">没有匹配的任务，请换个关键词。</p>';return}
  const j=current
  const preserve=root.dataset.id===j.id&&root.querySelector('details')?.open
  root.dataset.id=j.id
  const people=Object.keys(names).map(r=>{
    const events=j.events.filter(a=>a.role===r)
    const model=events.findLast(a=>a.model)?.model
    const last=events.at(-1)
    return '<div class="person"><span class="avatar '+r+'">'+r+'</span><div><b>'+names[r]+'</b><div class="role">'+e(last?step[last.phase]:'无参与记录')+'</div><small>'+e(model||(last?({C:'统筹与验收',D:'技术分析',W:'独立复核'})[r]:'本任务未记录'))+'</small></div></div>'
  }).join('')
  const stages=filter==='all'?j.events:j.events.filter(a=>['review','blocked','revise','verified','expired'].includes(a.phase)||a.proof)
  const rows=stages.map(a=>'<section class="event"><time>'+e(a.label||(a.time?time(a.time):''))+'</time><span class="avatar '+e(a.role)+'">'+e(a.role)+'</span><div><div class="who"><b>'+e(names[a.role])+'</b>'+badge(a.phase,step[a.phase])+(a.model?'<small>'+e(a.model)+'</small>':'')+'</div><p>'+e(a.body)+'</p>'+(a.proof?'<div class="proof">'+e(a.proof)+'</div>':'')+'</div></section>').join('')
  const extra=j.ref?'<details class="receipt" '+(preserve?'open':'')+'><summary>查看原始回执</summary><p class="id">'+e(j.ref)+'</p><p>'+e(j.receipt||'未找到原回执，请核对 WorkBuddy 记录。')+'</p></details>':''
  const revision=j.events.filter(a=>a.phase==='revise').length
  const span=j.events.length>1&&!j.archive&&j.events[0].time&&j.events.at(-1).time?'　·　事件跨度 '+Math.round((j.events.at(-1).time-j.events[0].time)/1000)+' 秒':''
  const hint=j.archive?'教学示例为虚构数据，不代表真实调用或模型回执。':j.phase==='stale'?'长时间未收到更新，请核对原任务。':j.phase==='received'?'已收到回复，仍需 Codex 根据原任务独立验收。':'这里只显示本地记录。未出现回执时，无法确定对方是否已开始处理。'
  root.innerHTML='<div class="kicker"><span class="id">'+e(j.id)+'</span>'+badge(j.phase)+'<span>'+e(j.date||(j.time?date(j.time):'本地收件箱'))+'</span></div><h1>'+e(j.title)+'</h1><div class="sub">'+e(j.source||'本地协作记录')+'　·　'+j.events.length+' 条记录　·　补交 '+revision+' 次'+span+'</div><div class="roster">'+people+'</div><div class="panel"><div class="line"><h2>协作时间线</h2><div class="actions"><button data-filter="all" aria-pressed="'+(filter==='all')+'">全部过程</button><button data-filter="key" aria-pressed="'+(filter==='key')+'">复核与证据</button></div></div>'+(rows||'<p class="empty">当前没有复核或验收记录。</p>')+extra+'</div><div class="hint">'+hint+'</div>'
}
$('jobs').onclick=ev=>{const id=ev.target.closest('[data-job]')?.dataset.job;if(id){selected=id;history.replaceState(null,'','#'+id);filter='all';list();render()}}
window.onhashchange=()=>{selected=location.hash.slice(1);$('query').value='';filter='all';list();render()}
$('query').oninput=()=>{list();render()}
$('detail').onclick=ev=>{const f=ev.target.closest('[data-filter]')?.dataset.filter;if(f){filter=f;render()}}
function update(data){
  const signature=JSON.stringify(data)
  if(signature===last&&live)return
  state=data
  for(const job of state.jobs){
    const first=job.events[0]
    if(job.id.startsWith('DSH-')&&job.title.length===38&&first?.body?.startsWith(job.title)&&first.body.length>38)
      job.title=job.title.split(/[。！？]/)[0]||job.title
  }
  $('inbox').textContent=data.inbox
  list()
  render()
  last=signature
}
async function refresh(){
  if(loading)return
  loading=true
  try{
    const res=await fetch('/state',{cache:'no-store',headers:{'X-Console':'1'},signal:AbortSignal.timeout(4000)})
    if(!res.ok)throw Error('unavailable')
    update(await res.json())
    live=true
    $('connection').textContent='本地服务已连接'
    $('connection').className='ok'
    $('clock').textContent=time(Date.now())+' 更新'
    $('offline').hidden=true
  }catch{
    live=false
    $('connection').textContent='数据暂不可用'
    $('connection').className='down'
    $('inbox').textContent='状态未知'
    $('offline').hidden=false
    if(!last)$('detail').textContent='等待本地服务恢复…'
  }finally{loading=false}
}
$('reload').onclick=refresh
refresh()
setInterval(refresh,2000)
