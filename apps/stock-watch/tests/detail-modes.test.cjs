const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ux = fs.readFileSync('src/pages/detail/detail.ux', 'utf8')
let mountNumber = 0
function mount (syncResponse, initialTime) {
  const requests = []; const reads = []; const writes = []; const timers = new Map(); let timerId = 0; let backs = 0; let cancellations = 0
  let now = initialTime === undefined ? Date.now() : initialTime
  class Clock extends Date { constructor (...args) { super(...(args.length ? args : [now])) } static now () { return now } }
  const context = {createMarketFetch: native => native, globalThis: {}, Date: Clock, isFinite, setTimeout(fn, delay) { const id = ++timerId; timers.set(id, { fn, delay }); return id }, clearTimeout(id) { timers.delete(id) }, router: { back() { backs++ } }, fetch: { fetch(request) { requests.push(request); if (syncResponse) request.success(syncResponse); return function () { cancellations++ } } }, storage: { get(request) { reads.push(request) }, set(request) { writes.push(request) } }, readStoredValue(value) { return typeof value === 'string' ? value : value && value.data || '' }, setNow(value) { now = value } }
  vm.createContext(context)
  for (const module of ['history', 'intraday']) vm.runInContext(fs.readFileSync('src/services/' + module + '.js', 'utf8').replace(/export /g, ''), context)
  vm.runInContext(ux.match(/<script>([\s\S]*?)<\/script>/)[1].replace(/^import .*$/gm, '').replace('export default', 'globalThis.definition ='), context)
  const definition = context.globalThis.definition
  const code = 'T' + (++mountNumber)
  function page(pageCode) { return { ...definition, ...definition.public, ...definition.private, market: '1', code: pageCode || code, name: '测试' } }
 return { page: page(), newPage: page, requests, reads, writes, timers, backs: () => backs, cancellations: () => cancellations, setNow: context.setNow }
}
const intraday = (previous = 10) => ({ code: 200, data: JSON.stringify({ rc: 0, data: { preClose: previous, trends: ['2026-10-19 09:30,10,1,1', '2026-10-19 10:45,11,1,1'] } }) })
const history = () => ({ code: 200, data: JSON.stringify({ rc: 0, data: { klines: ['2026-10-13,10,10', '2026-10-14,10,12'] } }) })
function swipe(page, x1, y1, x2, y2) {
  page.onTouchStart({ touches: [{ clientX: x1, clientY: y1, identifier: 1 }] })
  page.onTouchMove({ touches: [{ clientX: x2, clientY: y2, identifier: 1 }] })
  page.onTouchEnd({ changedTouches: [{ clientX: x2, clientY: y2, identifier: 1 }] })
}
test('first entry waits for raw storage, defaults intraday on failure and restores history on reentry', () => {
  const m = mount(); m.page.onShow(); assert.equal(m.requests.length, 0)
  m.reads[0].fail(); assert.equal(m.page.mode, 'intraday'); assert.match(m.requests[0].url, /trends2/)
  m.page.switchChart(); assert.equal(m.writes[0].value, 'history'); m.writes[0].success()
  const next = m.newPage(); next.onShow(); m.reads[1].success('history'); assert.equal(next.mode, 'history'); assert.match(m.requests[2].url, /kline/)
})
test('late preference read cannot undo user swipe, hidden reads and responses cannot mutate page', () => {
  const m = mount(); m.page.onShow(); m.page.switchChart(); m.reads[0].success('intraday'); assert.equal(m.page.mode, 'history')
  m.page.onHide(); m.requests[0].success(history()); assert.equal(m.page.ready, false); assert.equal(m.timers.size, 0)
  const p = m.newPage(); p.onShow(); p.onDestroy(); m.reads[1].success('history'); assert.equal(p.modeRestored, false)
  p.onShow(); m.reads[2].success('intraday'); assert.equal(p.mode, 'history')
})
test('both horizontal swipe directions toggle, vertical and multitouch do not; trailing clicks suppressed', () => {
  const m = mount(); m.page.onShow(); m.reads[0].success('')
  swipe(m.page, 300, 250, 200, 255); assert.equal(m.page.mode, 'history')
  m.page.goBack(); m.page.retry(); m.page.selectChart(); assert.equal(m.backs(), 0); assert.equal(m.requests.length, 2)
  swipe(m.page, 200, 250, 300, 255); assert.equal(m.page.mode, 'intraday')
  swipe(m.page, 200, 150, 210, 300); assert.equal(m.page.mode, 'intraday')
  m.page.onTouchStart({ touches: [{ clientX: 200, clientY: 250 }, { clientX: 210, clientY: 250 }] }); m.page.onTouchEnd({ changedTouches: [{ clientX: 300, clientY: 250 }] }); assert.equal(m.page.mode, 'intraday')
})
test('rapid mode persistence serializes writes and ends at final selection', () => {
  const m = mount(); m.page.onShow(); m.reads[0].success('')
  m.page.switchChart(); m.page.switchChart(); m.page.switchChart(); m.page.switchChart()
  assert.equal(m.writes.length, 1); assert.equal(m.writes[0].value, 'history')
  m.writes[0].success(); assert.equal(m.writes.length, 2); assert.equal(m.writes[1].value, 'intraday'); m.writes[1].success()
})
test('intraday fixed trading axis leaves future blank and computes change from previous close', () => {
  const m = mount(); m.page.onShow(); m.reads[0].success(''); m.requests[0].success(intraday())
  assert.equal(m.requests[0].responseType, 'json')
  assert.equal(m.page.ready, true); assert.equal(m.page.lastDate, '15:00'); assert.equal(m.page.periodChange, '+10.00%')
  assert.equal(m.page.chartViews[0].width, 350 * 75 / 240); assert.equal(m.page.chartDatasets[0].data.length, 76); assert.match(m.page.closeDate, /10:45$/)
  assert.equal(m.timers.size, 1); assert.equal([...m.timers.values()][0].delay, 60000)
})
test('mode cache renders immediately; stale different-mode response and refresh failure preserve current chart', () => {
  const m = mount(); m.page.onShow(); m.reads[0].success(''); m.requests[0].success(intraday())
  const cached = m.page.chartDatasets; m.page.switchChart(); assert.equal(m.page.ready, false); m.page.switchChart()
  assert.equal(m.page.ready, true); assert.equal(m.page.chartDatasets, cached)
  m.requests[1].success(history()); assert.equal(m.page.mode, 'intraday'); assert.equal(m.page.chartDatasets, cached)
  m.requests[2].fail(); assert.equal(m.page.ready, true); assert.equal(m.page.chartDatasets, cached)
})
test('refresh occurs only in visible intraday mode; pending responses are cancelled on hide/destroy', () => {
  const m = mount(); m.page.onShow(); m.reads[0].success(''); m.requests[0].success(intraday())
  const [id, timer] = [...m.timers.entries()][0]; m.timers.delete(id); timer.fn(); assert.equal(m.requests.length, 2)
  m.page.onHide(); m.requests[1].success(intraday(20)); assert.equal(m.page.periodChange, '+10.00%'); assert.equal(m.timers.size, 0)
  m.page.onShow(); assert.equal(m.requests.length, 3); m.requests[2].success(intraday()); m.page.switchChart(); assert.equal(m.timers.size, 0)
  m.page.onDestroy(); assert.equal(m.timers.size, 0)
})
test('empty intraday preserves full axis and uses native chart without image rendering', () => {
  const m = mount(); m.page.onShow(); m.reads[0].success(''); m.requests[0].success({ code: 200, data: '{"data":null}' })
  assert.equal(m.page.ready, false); assert.equal(m.page.firstDate, '09:30'); assert.equal(m.page.lastDate, '15:00')
  assert.match(ux, /<chart/); assert.doesNotMatch(ux, /<svg|<polyline|<image|chartPng/)
})

test('immediate reentry honors latest selection even before serialized storage write finishes', () => {
  const m = mount(); m.page.onShow(); m.reads[0].success(''); m.page.switchChart(); m.page.onHide()
  const next = m.newPage(); next.onShow(); m.reads[1].success('intraday')
  assert.equal(next.mode, 'history'); assert.equal(m.writes.length, 1)
})

test('axis is absent before preference restore, HK uses its session and unsupported markets never invent times', () => {
  const m = mount(); m.page.market = '116'; m.page.onShow()
  assert.equal(m.page.firstDate, ''); assert.equal(m.page.lastDate, '')
  m.reads[0].success(''); assert.equal(m.page.firstDate, '09:30'); assert.equal(m.page.lastDate, '16:00')
  const unsupported = m.newPage(); unsupported.market = '155'; unsupported.onShow(); m.reads[1].success('')
  assert.equal(unsupported.firstDate, ''); assert.equal(unsupported.lastDate, '')
  assert.equal(unsupported.statusTitle, '无法查看走势'); assert.equal(m.requests.length, 1)
  assert.match(ux, /firstDate && lastDate &&/)
})


test('native chart key remounts immutable axes on mode and elapsed-range changes', () => {
 const m=mount();m.page.onShow();m.reads[0].success('');m.requests[0].success(intraday())
 const first=m.page.chartViews[0].key;m.page.retry()
 m.requests[1].success({code:200,data:JSON.stringify({data:{preClose:10,trends:['2026-10-19 09:30,10','2026-10-19 10:46,11']}})})
 assert.notEqual(m.page.chartViews[0].key,first);assert.equal(m.page.chartViews[0].width,350*76/240)
 m.page.switchChart();m.requests[2].success(history());assert.match(m.page.chartViews[0].key,/^history-/)
 assert.equal(m.page.chartViews[0].width,350);assert.match(ux,/tid="key"/)
})

test('complete normalized intraday data skips redraw but intermediate and previous-close corrections render', () => {
 const m=mount();m.page.onShow();m.reads[0].success('');m.requests[0].success(intraday())
 const view=m.page.chartViews;const data=m.page.chartDatasets
 m.page.retry();m.requests[1].success(intraday())
 assert.equal(m.page.chartViews,view);assert.equal(m.page.chartDatasets,data)
 m.page.retry();m.requests[2].success({code:200,data:JSON.stringify({rc:0,data:{preClose:10,trends:['2026-10-19 09:30,9.5,1,1','2026-10-19 10:45,11,1,1']}})})
 assert.notEqual(m.page.chartViews,view);assert.equal(m.page.latest,'11.00')
 const correctedView=m.page.chartViews
 m.page.retry();m.requests[3].success({code:200,data:JSON.stringify({rc:0,data:{preClose:9,trends:['2026-10-19 09:30,9.5,1,1','2026-10-19 10:45,11,1,1']}})})
 assert.notEqual(m.page.chartViews,correctedView);assert.equal(m.page.periodChange,'+22.22%');assert.equal([...m.timers.values()][0].delay,60000)
})

test('bounded module chart cache renders across page instances and still refreshes on entry', () => {
 const m=mount();m.page.onShow();m.reads[0].success('intraday');m.requests[0].success(intraday())
 const data=m.page.chartDatasets;m.page.onHide()
 const next=m.newPage();next.onShow();m.reads[1].success('intraday')
 assert.equal(next.ready,true);assert.equal(next.chartDatasets,data);assert.equal(m.requests.length,2)
 assert.equal(m.requests[1].responseType,'json')
})

test('intraday cache does not cross a market day', () => {
 const m=mount(null,Date.UTC(2026,9,19,5));m.page.onShow();m.reads[0].success('intraday');m.requests[0].success(intraday());m.page.onHide()
 const next=m.newPage();m.setNow(Date.UTC(2026,9,20,5));next.onShow();m.reads[1].success('intraday')
 assert.equal(next.ready,false);assert.equal(m.requests.length,2)
})

test('chart cache evicts least recently used entries after its fixed capacity', () => {
 const m=mount()
 for(let i=1;i<=13;i++){
  const page=m.newPage('S'+i)
  page.onShow();m.reads[i-1].success('intraday');m.requests[i-1].success(intraday());page.onHide()
 }
 const reopened=m.newPage('S1');reopened.onShow();m.reads[13].success('intraday')
 assert.equal(reopened.ready,false);assert.equal(m.requests.length,14)
})

test('mode switch and hide cancel the active request; synchronous callback is safe', () => {
 const m=mount();m.page.onShow();m.reads[0].success('');m.page.switchChart()
 assert.equal(m.cancellations(),1)
 m.page.onHide();assert.equal(m.cancellations(),2)
 const sync=mount(history());sync.page.onShow();sync.reads[0].success('history')
 // A synchronous response can finish before the fetch factory returns its cancel function.
 assert.equal(sync.requests.length,1);assert.equal(sync.page.ready,true);assert.equal(sync.page.requestCancel,null)
})
