const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const loadService = require('../scripts/load-service.cjs')

const market = loadService('market-fetch')
const quotes = loadService('quotes')
const history = loadService('history')
const intraday = loadService('intraday')
const plain = value => JSON.parse(JSON.stringify(value))
const quoteUrl = quotes.buildQuoteUrl([{ market: '1', code: '600000', name: '浦发银行' }])
const intradayUrl = intraday.buildIntradayUrl('1', '600000')
const historyWindow = { start: '2026-04-01', end: '2026-10-18' }
const historyUrl = history.buildHistoryUrl('1', '600000', historyWindow)

function quoteRow (fields = {}) {
  return { f2: 10.25, f3: 2.5, f4: 0.25, f12: '600000', f13: '1', f14: '浦发银行', f18: 10, ...fields }
}
function eastQuote (fields) { return { rc: 0, data: { diff: [quoteRow(fields)] } } }
function quoteText (symbol, fields = {}) {
  const values = Array(33).fill('')
  Object.assign(values, { 2: '600000', 3: '10.25', 4: '10', 30: '20261019104530', 31: '0.25', 32: '2.5', ...fields })
  return `v_${symbol}="${values.join('~')}";`
}
function stockResponse (symbol, code, data, fields = {}) {
  const quote = Array(33).fill('0')
  Object.assign(quote, { 2: code, 4: '10', 30: '2026-10-19 10:45:30', ...fields })
  return { code: 0, data: { [symbol]: { qt: { [symbol]: quote }, data } } }
}
function tencentQuote (symbol = 'sh600000', fields = {}) {
  return quoteText(symbol, { 2: '600000', ...fields })
}
function tencentMinute () {
  return stockResponse('sh600000', '600000', {
    date: '20261019', data: ['0925 9.9 1', '0930 10 1', '1045 10.25 1', '1046 11 1', '1200 10.3 1', '1300 10.4 1', '1501 11 1'],
  })
}
function tencentDaily () {
  const response = stockResponse('sh600000', '600000', null)
  response.data.sh600000.day = [['2026-04-20', '10', '10.1', '10.2', '9.9'], ['2026-10-16', '10.1', '10.25', '10.3', '10']]
  return response
}
function makeTimerHost () {
  const timers = new Map()
  let nextId = 0
  return {
    timers,
    setTimeout (fn, delay) { const id = ++nextId; timers.set(id, { fn, delay }); return id },
    clearTimeout (id) { timers.delete(id) },
    fireNext () { const [id, timer] = timers.entries().next().value || []; if (timer) { timers.delete(id); timer.fn() } },
  }
}
function harness (respond) {
  const requests = []
  const result = { success: [], fail: [] }
  const timers = makeTimerHost()
  const nativeFetch = { fetch (request) { requests.push(request); if (respond) respond(request, requests.length - 1, result) } }
  const service = loadService('market-fetch', { setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout })
  const cancel = service.createMarketFetch(nativeFetch).fetch({
    url: quoteUrl, responseType: 'text',
    success (response) { result.success.push(response) },
    fail (error, code) { result.fail.push({ error, code }) },
  })
  return { requests, result, timers, cancel }
}
function reply (request, code, data) { request.success({ code, data }) }

test('successful EastMoney quote is returned directly without retry', () => {
  const payload = eastQuote()
  const h = harness((request, index) => { if (index === 0) reply(request, 200, payload) })
  assert.equal(h.requests.length, 1)
  assert.match(h.requests[0].url, /push2\.eastmoney\.com/)
  assert.equal(h.result.success.length, 1)
  assert.equal(h.result.fail.length, 0)
  assert.deepEqual(plain(JSON.parse(h.result.success[0].data)), eastQuote())
  assert.equal(h.requests[0].responseType, 'text')
  assert.equal(h.timers.timers.size, 0)
})

test('successful native JSON payload is passed through by reference without a stringify/parse cycle', () => {
  const payload = eastQuote()
  const outcomes = []
  market.createMarketFetch({ fetch (request) { reply(request, 200, payload) } })
    .fetch({ url: quoteUrl, responseType:'json', success:value => outcomes.push(value) })
  assert.equal(outcomes.length,1)
  assert.strictEqual(outcomes[0].data,payload)
})

test('recently usable source is tried first per quote scope and a failure immediately falls back', () => {
  const requests = []; let tencentCalls = 0
  const service = market.createMarketFetch({ fetch (request) {
    requests.push(request)
    if (request.url.indexOf('qt.gtimg.cn') >= 0) {
      tencentCalls++
      if (tencentCalls === 1) reply(request,200,tencentQuote())
      else request.fail(new Error('Tencent unavailable'))
    } else if (requests.length <= 2) request.fail(new Error('EastMoney unavailable'))
    else if (request.url.indexOf('push2.eastmoney.com') >= 0) reply(request,200,{
      rc:0,data:{diff:[quoteRow()]},
    })
    else request.fail(new Error('unexpected source'))
  } })
  const request = () => service.fetch({url:quoteUrl,responseType:'json',success:()=>{},fail:()=>assert.fail('EastMoney fallback should succeed')})
  request()
  assert.match(requests[0].url,/push2\.eastmoney/)
  assert.match(requests[2].url,/qt\.gtimg\.cn/)
  const before = requests.length
  request()
  assert.match(requests[before].url,/qt\.gtimg\.cn/)
  assert.match(requests[before + 1].url,/push2\.eastmoney/)
})

test('source preference expires after two minutes without sliding on a 60-second success', () => {
  let now = 0; const requests = []; let tencentCalls = 0
  class FakeDate extends Date { static now () { return now } }
  const service = loadService('quote-fetch',{Date:FakeDate}).createMarketFetch({fetch(request) {
    requests.push(request)
    if (request.url.indexOf('qt.gtimg.cn') >= 0) {
      tencentCalls++
      reply(request,200,tencentQuote())
    } else if (requests.length <= 2) request.fail(new Error('primary providers unavailable'))
    else reply(request,200,{rc:0,data:{diff:[quoteRow()]}})
  }})
  function fetch () { service.fetch({url:quoteUrl,responseType:'json',success:()=>{},fail:()=>assert.fail('expected quote')}) }
  fetch()
  assert.equal(requests.length,3)
  assert.match(requests[0].url,/push2\.eastmoney/)
  assert.match(requests[1].url,/push2his\.eastmoney/)
  assert.match(requests[2].url,/qt\.gtimg\.cn/)
  now = 60000
  const beforeSecond = requests.length; fetch()
  assert.equal(requests.length-beforeSecond,1)
  assert.match(requests[beforeSecond].url,/qt\.gtimg\.cn/)
  now = 120001
  const beforeThird = requests.length; fetch()
  assert.equal(requests.length-beforeThird,1)
  assert.match(requests[beforeThird].url,/push2\.eastmoney/)
})

test('identical pending requests are shared and a stale consumer does not cancel another consumer', () => {
  const requests = []; const outcomes = []; let firstCurrent = true
  const service = market.createMarketFetch({ fetch (request) { requests.push(request) } })
  const firstCancel = service.fetch({url:quoteUrl,responseType:'json',isCurrent:()=>firstCurrent,success:()=>outcomes.push('first')})
  service.fetch({url:quoteUrl,responseType:'json',isCurrent:()=>true,success:()=>outcomes.push('second')})
  assert.equal(requests.length,1)
  firstCurrent = false
  firstCancel()
  reply(requests[0],200,eastQuote())
  assert.deepEqual(outcomes,['second'])
  service.fetch({url:quoteUrl,responseType:'json',success:()=>outcomes.push('third')})
  assert.equal(requests.length,2,'completed request is removed immediately, not kept as a cache')
})

test('cancelling the final subscriber clears the timeout and releases the in-flight entry', () => {
  const timers = makeTimerHost(); const requests = []
  const service = loadService('quote-fetch',{setTimeout:timers.setTimeout,clearTimeout:timers.clearTimeout})
    .createMarketFetch({fetch(request) { requests.push(request) }})
  const cancel = service.fetch({url:quoteUrl,responseType:'json'})
  assert.equal(timers.timers.size,1)
  cancel()
  assert.equal(timers.timers.size,0)
  service.fetch({url:quoteUrl,responseType:'json'})
  assert.equal(requests.length,2,'a request whose consumers all cancelled is not retained')
})

test('late callback from a cancelled request cannot remove its replacement from the in-flight map', () => {
  const timers = makeTimerHost(); const requests = []; const outcomes = []
  const service = loadService('quote-fetch',{setTimeout:timers.setTimeout,clearTimeout:timers.clearTimeout})
    .createMarketFetch({fetch(request) { requests.push(request) }})
  const cancelOld = service.fetch({url:quoteUrl,responseType:'json',success:()=>outcomes.push('old')})
  cancelOld()
  service.fetch({url:quoteUrl,responseType:'json',success:()=>outcomes.push('new')})
  assert.equal(requests.length,2)
  reply(requests[0],200,eastQuote())
  requests[0].fail(new Error('late failure from cancelled task'))
  service.fetch({url:quoteUrl,responseType:'json',success:()=>outcomes.push('shared')})
  assert.equal(requests.length,2,'third consumer must join the replacement task')
  reply(requests[1],200,eastQuote())
  assert.deepEqual(outcomes,['new','shared'])
})

test('socket failure falls through to Tencent A-share quotes using public GET only', () => {
  const h = harness((request, index) => {
    if (index === 0) request.fail(new Error('UND_ERR_SOCKET'))
    if (index === 1) request.fail(new Error('UND_ERR_SOCKET'))
    if (index === 2) reply(request, 200, tencentQuote())
  })
  assert.equal(h.requests.length, 3)
  assert.equal(h.requests[2].url, 'https://qt.gtimg.cn/q=sh600000')
  assert.deepEqual(Object.keys(h.requests[2]).sort(), ['fail', 'method', 'responseType', 'success', 'url'])
  assert.equal(h.requests[2].method, 'GET')
  assert.equal(h.requests[2].responseType, 'text')
  assert.equal(h.result.success.length, 1)
  const normalized = quotes.normalizeQuotes(JSON.parse(h.result.success[0].data), [{ market: '1', code: '600000' }])[0]
  assert.equal(normalized.price, '10.25')
  assert.equal(normalized.change, 2.5)
})

test('HTTP and invalid EastMoney quote payloads both advance to the Tencent quote adapter', () => {
  for (const primary of [
    request => reply(request, 503, 'unavailable'),
    request => reply(request, 200, '{broken json'),
    request => reply(request, 200, JSON.stringify({ rc: 0, data: { diff: [{ ...quoteRow(), f12: '600001' }] } })),
  ]) {
    const h = harness((request, index) => {
      if (index === 0) primary(request)
      else if (index === 1) request.fail(new Error('socket'))
      else if (index === 2) reply(request, 200, tencentQuote())
    })
    assert.equal(h.result.success.length, 1)
    assert.match(h.requests[2].url, /^https:\/\/qt\.gtimg\.cn\/q=/)
  }
})

test('Tencent US quote preserves exact ticker identity and normalizes its local timestamp response', () => {
  const usUrl = quotes.buildQuoteUrl([{ market: '105', code: 'AAPL' }])
  const requests = []; const result = []
  const service = market.createMarketFetch({ fetch (request) {
    requests.push(request)
    if (requests.length === 1) request.fail(new Error('socket'))
    else if (requests.length === 2) request.fail(new Error('socket'))
    else if (requests.length === 3) reply(request, 200, quoteText('usAAPL', { 2: 'AAPL.OQ', 3: '190.5', 4: '189', 30: '2026-10-16 16:00:02', 31: '1.5', 32: '0.79' }))
  } })
  service.fetch({ url: usUrl, responseType: 'text', success: value => result.push(value), fail: () => assert.fail('US Tencent quote should succeed') })
  assert.equal(requests[2].url, 'https://qt.gtimg.cn/q=usAAPL')
  const row = JSON.parse(result[0].data).data.diff[0]
  assert.equal(row.f12, 'AAPL'); assert.equal(row.f13, '105'); assert.equal(row.f2, 190.5); assert.equal(row.timestamp, '2026-10-16 16:00:02')
})

test('Tencent A intraday fallback passes the real parser and excludes premarket, lunch, future and other-day rows', () => {
  const requests = []; let response
  market.createMarketFetch({ fetch (request) {
    requests.push(request)
    if (requests.length < 3) request.fail(new Error('socket'))
    else reply(request, 200, tencentMinute())
  } }).fetch({ url: intradayUrl, responseType: 'text', success: value => { response = value }, fail: () => assert.fail('Tencent minute should succeed') })
  assert.match(requests[2].url, /minute\/query\?code=sh600000$/)
  const parsed = intraday.parseIntraday(response.data, '1')
  assert.deepEqual(plain(parsed.points.map(point => point.time)), ['09:30', '10:45'])
  assert.equal(parsed.labels[1], '15:00')
})

test('Tencent US intraday fallback uses UsMinute and a bounded 09:30–16:00 native session', () => {
  const url = intraday.buildIntradayUrl('105', 'AAPL')
  const requests = []; let response
  const usMinute = stockResponse('usAAPL', 'AAPL.OQ', {
    date: '20261016', data: ['0929 345 1', '0930 346 1', '1045 347 1', '1046 500 1', '1600 349 1'],
  }, { 4: '342', 30: '2026-10-16 10:45:02' })
  market.createMarketFetch({ fetch (request) {
    requests.push(request)
    if (requests.length < 3) request.fail(new Error('socket'))
    else reply(request, 200, usMinute)
  } }).fetch({ url, responseType: 'text', success: value => { response = value }, fail: () => assert.fail('US minute should succeed') })
  assert.equal(requests[2].url, 'https://web.ifzq.gtimg.cn/appstock/app/UsMinute/query?code=usAAPL')
  const parsed = intraday.parseIntraday(response.data, '105')
  assert.deepEqual(plain(parsed.points.map(point => point.time)), ['09:30', '10:45'])
  assert.equal(parsed.session.end, '16:00')
  assert.ok(parsed.points.every(point => point.x <= 390))
})

test('Tencent history fallback emits canonical rows and requests unadjusted daily bars', () => {
  const requests = []; let response
  market.createMarketFetch({ fetch (request) {
    requests.push(request)
    if (requests.length < 3) request.fail(new Error('socket'))
    else reply(request, 200, tencentDaily())
  } }).fetch({ url: historyUrl, responseType: 'text', success: value => { response = value }, fail: () => assert.fail('Tencent history should succeed') })
  const url = new URL(requests[2].url)
  assert.equal(url.searchParams.get('param'), 'sh600000,day,,2026-10-18,250,')
  assert.equal(url.searchParams.has('fqt'), false)
  assert.deepEqual(plain(history.parseHistory(response.data, historyWindow)), [
    { date: '2026-04-20', close: 10.1 }, { date: '2026-10-16', close: 10.25 },
  ])
})

test('US history skips Tencent and keeps the unadjusted EastMoney request contract', () => {
  const usUrl = history.buildHistoryUrl('105', 'AAPL', historyWindow)
  const requests = []; let response
  market.createMarketFetch({ fetch (request) {
    requests.push(request)
    if (requests.length < 3) request.fail(new Error('socket'))
    else reply(request, 200, { rc: 0, data: { market: '105', code: 'AAPL', klines: ['2026-10-16,190,191,192,189'] } })
  } }).fetch({ url: usUrl, responseType: 'text', success: value => { response = value }, fail: () => assert.fail('US EastMoney history should succeed') })
  assert.equal(requests.length, 3)
  assert.ok(requests.every(request => !request.url.includes('finance.qq.com')))
  assert.match(requests[0].url, /fqt=0/)
  assert.match(requests[2].url, /push2delay\.eastmoney\.com/)
  assert.deepEqual(plain(history.parseHistory(response.data, historyWindow)), [{ date: '2026-10-16', close: 191 }])
})

test('a timed-out primary source cannot overwrite later success when its callback arrives late', () => {
  const timers = makeTimerHost(); const requests = []; const outcomes = []
  const service = loadService('market-fetch', { setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout })
  service.createMarketFetch({ fetch (request) { requests.push(request); if (requests.length === 2) reply(request, 200, eastQuote({ f2: 11 })) } })
    .fetch({ url: quoteUrl, responseType: 'text', success: value => outcomes.push(value), fail: () => assert.fail('second source should succeed') })
  assert.equal([...timers.timers.values()][0].delay, 2500)
  timers.fireNext()
  assert.equal(requests.length, 2)
  assert.equal(timers.timers.size, 0)
  reply(requests[0], 200, eastQuote({ f2: 99 }))
  assert.equal(outcomes.length, 1)
  assert.equal(JSON.parse(outcomes[0].data).data.diff[0].f2, 11)
})

test('stale page requests stop before another provider and cancel clears the active timeout', () => {
  const timers = makeTimerHost(); const requests = []; let current = true
  const service = loadService('market-fetch', { setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout })
  const cancel = service.createMarketFetch({ fetch (request) { requests.push(request) } }).fetch({ url: quoteUrl, isCurrent: () => current })
  assert.equal(requests.length, 1); assert.equal(timers.timers.size, 1)
  current = false
  requests[0].fail(new Error('socket'))
  assert.equal(requests.length, 1)
  cancel()
  assert.equal(timers.timers.size, 0)
})

test('wrong Tencent security and malformed Tencent dates are rejected before a valid later source', () => {
  for (const invalidTencent of [
    stockResponse('sh600000', '600001', { date: '20261019', data: ['0930 10 1'] }),
    stockResponse('sh600000', '600000', { date: '20260230', data: ['0930 10 1'] }),
  ]) {
    const requests = []; let response
    market.createMarketFetch({ fetch (request) {
      requests.push(request)
      if (requests.length < 3) request.fail(new Error('socket'))
      else if (requests.length === 3) reply(request, 200, invalidTencent)
      else reply(request, 200, { rc: 0, data: { market: '1', code: '600000', prePrice: 10, trends: ['2026-10-19 09:30,10,,'] } })
    } }).fetch({ url: intradayUrl, responseType: 'text', success: value => { response = value }, fail: () => assert.fail('valid delay source should succeed') })
    assert.equal(requests.length, 4)
    assert.match(requests[3].url, /push2delay\.eastmoney\.com/)
    assert.equal(intraday.parseIntraday(response.data, '1').points.length, 1)
  }
})

test('valid empty provider payloads return one successful empty state rather than a terminal failure', () => {
  const requests = []; const successes = []; const failures = []
  market.createMarketFetch({ fetch (request) {
    requests.push(request)
    reply(request, 200, { rc: 0, data: null })
  } }).fetch({ url: intradayUrl, responseType: 'text', success: value => successes.push(value), fail: error => failures.push(error) })
  assert.equal(requests.length, 4)
  assert.equal(successes.length, 1)
  assert.equal(failures.length, 0)
  assert.deepEqual(plain(JSON.parse(successes[0].data)), { rc: 0, data: null })
})

test('all sources failing produce a single terminal failure callback', () => {
  const requests = []; const failures = []; const successes = []
  market.createMarketFetch({ fetch (request) { requests.push(request); request.fail(new Error('upstream down')) } })
    .fetch({ url: quoteUrl, success: value => successes.push(value), fail: (error, code) => failures.push({ error, code }) })
  assert.equal(requests.length, 4)
  assert.equal(successes.length, 0)
  assert.equal(failures.length, 1)
  assert.equal(failures[0].code, 1000)
})

test('real detail page mounts with the real market factory and becomes ready from Tencent intraday data', () => {
  const ux = fs.readFileSync('src/pages/detail/detail.ux', 'utf8')
  const timers = makeTimerHost(); const requests = []; const reads = []; let upstreamDown = false
  const services = Object.assign({}, loadService('market-fetch', { setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout }),
    loadService('history'), loadService('intraday'), loadService('session'))
  const context = {
    ...services, globalThis: {}, Date, isFinite,
    setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout,
    router: { back () {} },
    fetch: { fetch (request) {
      requests.push(request)
      if (upstreamDown) request.fail(new Error('UND_ERR_SOCKET'))
      else if (requests.length < 3) request.fail(new Error('UND_ERR_SOCKET'))
      else reply(request, 200, tencentMinute())
    } },
    storage: { get (request) { reads.push(request) }, set (request) { if (request.success) request.success() } },
    readStoredValue (value) { return typeof value === 'string' ? value : value && value.data || '' },
  }
  vm.createContext(context)
  const script = ux.match(/<script>([\s\S]*?)<\/script>/)[1]
    .replace(/^import .*$/gm, '').replace('export default', 'globalThis.definition =')
  vm.runInContext(script, context)
  const definition = context.globalThis.definition
  const page = { ...definition, ...definition.public, ...definition.private, market: '1', code: '600000', name: '浦发银行' }
  page.onShow()
  assert.equal(requests.length, 0)
  reads[0].success('intraday')
  assert.equal(requests.length, 3)
  assert.equal(page.ready, true)
  assert.equal(page.loading, false)
  assert.equal(page.chartViews.length, 1)
  assert.equal(page.chartViews[0].options.xAxis.max, 75)
  assert.equal(page.chartViews[0].width, 350 * 75 / 240)
  assert.equal(page.firstDate, '09:30')
  assert.equal(page.lastDate, '15:00')
  assert.match(page.closeDate, /10:45$/)
  assert.equal(page.pointCount, 2)
  assert.equal(timers.timers.size, 1)

  const lastQuote = page.latest
  const renderedChart = page.chartViews
  upstreamDown = true
  page.loadHistory()
  assert.equal(requests.length, 7)
  assert.equal(page.ready, true)
  assert.equal(page.latest, lastQuote)
  assert.equal(page.chartViews, renderedChart)
  assert.equal(page.loading, false)
})
