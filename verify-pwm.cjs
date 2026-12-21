// 仅供 PWM-01 纸面练习。无网络、文件、模型或设备操作。
const assert = require('node:assert/strict')
const counts = Array.from({ length: 600 }, (_, n) => n)
const original = n => n <= 210
const revised = n => n < 210
const frequencyHz = 12_000_000 / counts.length
assert.equal(frequencyHz, 20_000)
const highBefore = counts.filter(original).length
const highAfter = counts.filter(revised).length
assert.equal(highBefore, 211)
assert.equal(highAfter, 210)
assert.equal(counts.length - highAfter, 390)
assert.equal(highAfter * 100, counts.length * 35)
const changed = counts.filter(n => original(n) !== revised(n))
assert.deepEqual(changed, [210])
const boundary = [0, 209, 210, 599].map(n => [n, Number(original(n)), Number(revised(n))])
assert.deepEqual(boundary.map(row => row[2]), [1, 1, 0, 0])
console.log({frequencyHz, checked: counts.length, highBefore, highAfter, lowAfter: counts.length - highAfter, changed, boundary})
console.log('PASS PWM-01')
