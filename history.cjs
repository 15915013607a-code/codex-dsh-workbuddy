'use strict'
// Static, synthetic learning example. Does not read local receipts or call any model.
function history(){
  return [{
    id:'PWM-01',title:'教学演示 · 为什么多了一拍？',archive:true,phase:'verified',
    date:'离线示例',source:'虚构练习 · 未调用任何模型',
    events:[
      {role:'C',phase:'plan',label:'派单',body:'时钟 12 MHz，每周期计数 0 至 599。请计算 35% 占空比所需的高电平拍数。'},
      {role:'D',phase:'received',label:'分析',body:'一周期 600 拍，频率 20 kHz。高电平需要 210 拍。'},
      {role:'W',phase:'review',label:'复核',body:'候选写法 cnt <= 210 包含 0 和 210，共计 211 拍。'},
      {role:'C',phase:'revise',label:'返工',body:'修正比较条件，补测 0、209、210、599。'},
      {role:'D',phase:'received',label:'补交',body:'改成 cnt < 210，输出依次为高、高、低、低。'},
      {role:'C',phase:'verified',label:'验收',body:'可用本地脚本遍历 600 个值复算，修改后只有计数 210 发生变化。',proof:'node verify-pwm.cjs · 预期高 210 拍，低 390 拍'}
    ]
  }]
}
module.exports={history}
