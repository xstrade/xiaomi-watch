const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const context = {}
vm.runInNewContext(fs.readFileSync('src/services/intraday.js', 'utf8').replace(/export /g, '') + '\nglobalThis.api={buildIntradayUrl,parseIntraday}', context)
const { buildIntradayUrl, parseIntraday } = context.api
const rows = (trends, extra = {}) => ({ rc: 0, data: { trends, prePrice: 10, ...extra } })
const plain = value => JSON.parse(JSON.stringify(value))

test('intraday URL requests one day with timestamp then price and rejects unsupported symbols', () => {
  const url = new URL(buildIntradayUrl(1, '600000'))
  assert.equal(url.origin + url.pathname, 'https://push2.eastmoney.com/api/qt/stock/trends2/get')
  assert.equal(url.searchParams.get('ndays'), '1')
  assert.equal(url.searchParams.get('fields2'), 'f51,f53,f56,f58')
  assert.equal(url.searchParams.get('secid'), '1.600000')
  assert.throws(() => buildIntradayUrl(1, '600000&token=x'))
  assert.throws(() => buildIntradayUrl(200, 'TEST'))
  assert.throws(() => parseIntraday(rows([]), 200))
})

test('A shares 10:45 retains full 09:30-15:00 extent and leaves future empty', () => {
  const chart = parseIntraday(rows(['2026-10-19 09:30,10', '2026-10-19 10:45,11']), 1)
  assert.equal(chart.session.totalMinutes, 240)
  assert.deepEqual(plain(chart.labels), ['09:30', '15:00'])
  assert.equal(chart.points.length, 2)
  assert.equal(chart.points[1].x, 75)
  assert.equal(chart.points[1].x / chart.session.totalMinutes, 0.3125)
  assert.equal(chart.date, '2026-10-19')
  assert.equal(chart.previousClose, 10)
})

test('A shares and HK exclude lunch, preserve missing minutes, end at full extent', () => {
  const cn = parseIntraday(rows(['2026-10-19 09:29,10','2026-10-19 11:30,11','2026-10-19 12:00,12','2026-10-19 13:00,13','2026-10-19 13:03,14','2026-10-19 15:00,15','2026-10-19 15:01,16']), 0)
  assert.deepEqual(plain(cn.points.map(p => p.x)), [120,120,123,240])
  const hk = parseIntraday(rows(['2026-10-19 12:00,11','2026-10-19 12:30,12','2026-10-19 13:00,13','2026-10-19 16:00,14']), 116)
  assert.deepEqual(plain(hk.points.map(p => p.x)), [150,150,330])
  assert.equal(hk.session.totalMinutes,330)
})

test('US summer and winter provider timestamps normalize into one exchange date', () => {
  for (const [start, end, ticks] of [['21:30','04:00','77400|77400|100800|77400|100800'], ['22:30','05:00','81000|81000|104400|81000|104400']]) {
    const result = parseIntraday(rows(['2026-10-16 '+start+',10','2026-10-17 '+end+',11'], {beticks:ticks}), 105)
    assert.deepEqual(plain(result.points.map(p => [p.date,p.time,p.x])), [['2026-10-16','09:30',0],['2026-10-16','16:00',390]])
    assert.equal(result.session.totalMinutes,390)
  }
})

test('US partial response uses session metadata rather than first row as the open', () => {
  const result = parseIntraday(rows(['2026-10-16 22:45,10'], {beticks:'77400|77400|100800|77400|100800'}), 106)
  assert.equal(result.points[0].time,'10:45'); assert.equal(result.points[0].x,75)
  assert.throws(() => parseIntraday(rows(['2026-10-16 22:45,10']), 106))
  assert.equal(parseIntraday(rows(['2026-10-16 09:30,10','2026-10-16 16:00,11']), 107).points[1].x,390)
})

test('strict rows reject malformed dates/time/numeric data, deduplicate and retain newest session only', () => {
  const result = parseIntraday(rows(['2026-10-19 10:45,11','2026-10-19 09:30,10','2026-10-19 09:30,12','2026-10-18 15:00,13','2026-02-30 09:30,1','2026-10-19 24:00,1','2026-10-19 10:00,','2026-10-19 10:01,NaN','2026-10-19 10:02,Infinity','2026-10-19 10:03,-1','2026-10-19 10:04,0','2026-10-19 10:05,0x12','2026-10-19 10:06, 12','2026-10-19 10:07,true']), 1)
  assert.deepEqual(plain(result.points), [{date:'2026-10-19',time:'09:30',close:12,x:0},{date:'2026-10-19',time:'10:45',close:11,x:75}])
})

test('empty results keep full session and invalid API schema never fabricates values', () => {
  assert.equal(parseIntraday({rc:0,data:null},1).points.length,0)
  assert.equal(parseIntraday(JSON.stringify(rows([])),1).session.totalMinutes,240)
  assert.equal(parseIntraday(rows([], {prePrice:'--',preClose:0}),1).previousClose,null)
  assert.equal(parseIntraday(rows([], {prePrice:'--',preClose:12}),1).previousClose,12)
  assert.throws(() => parseIntraday({rc:1,data:null},1))
  assert.throws(() => parseIntraday({data:{}},1))
  assert.throws(() => parseIntraday(rows([], {market:116}),1))
  assert.throws(() => parseIntraday('invalid',1))
})
