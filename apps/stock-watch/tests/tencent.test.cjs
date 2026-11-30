const { test } = require('node:test')
const assert = require('node:assert/strict')
const loadService = require('../scripts/load-service.cjs')
const api = loadService('tencent')
const json = (value) => JSON.parse(JSON.stringify(value))

function serviceExports (name) { return loadService(name) }

function stockResponse (symbol, code, data, quoteOverrides = {}) {
  const quote = Array(33).fill('0')
  quote[1] = '名称编码不影响解析'
  quote[2] = code
  quote[4] = '99.5'
  quote[30] = '20261019104530'
  Object.assign(quote, quoteOverrides)
  return { code: 0, data: { [symbol]: { qt: { [symbol]: quote }, data } } }
}

test('Tencent supports mainland six-digit symbols and excludes Beijing market 0 codes', () => {
  assert.equal(api.tencentSymbol('1', '600000'), 'sh600000')
  assert.equal(api.tencentSymbol('0', '000001'), 'sz000001')
  for (const code of ['400001', '800001', '920001']) assert.equal(api.tencentSymbol('0', code), null)
  assert.equal(api.tencentSymbol('116', '00700'), null)
  assert.equal(api.tencentSymbol('0', '12345'), null)
})

test('Tencent intraday URL uses the exact supported security symbol', () => {
  assert.equal(api.buildTencentIntradayUrl('1', '600000'), 'https://web.ifzq.gtimg.cn/appstock/app/minute/query?code=sh600000')
  assert.equal(api.buildTencentIntradayUrl('105', 'AAPL'), 'https://web.ifzq.gtimg.cn/appstock/app/UsMinute/query?code=usAAPL')
  assert.equal(api.buildTencentIntradayUrl('116', '00700'), null)
})

test('intraday parser returns EastMoney shape, only same-day session prices up to quote time', () => {
  const response = stockResponse('sh600000', '600000', {
    date: '20261019',
    data: ['0925 99 1 2', '0930 100 1 2', '1045 101.25 1 2', '1046 103 1 2', '1130 102 1 2', '1200 100 1 2', '1300 101 1 2', '1501 105 1 2'],
  })
  const result = api.normalizeTencentIntraday(response, '1', '600000')
  assert.deepEqual(json(result), {
    rc: 0,
    data: {
      market: '1', code: '600000', prePrice: 99.5,
      trends: [
        '2026-10-19 09:30,100,,',
        '2026-10-19 10:45,101.25,,',
      ],
    },
  })
})

test('intraday parser accepts local-minute rows only; malformed or zero in-session prices reject', () => {
  const base = { date: '20261019', data: ['0930 100 1 2'] }
  const malformed = stockResponse('sh600000', '600000', { ...base, date: '20261018' })
  assert.throws(() => api.normalizeTencentIntraday(malformed, '1', '600000'), /date mismatch/)
  const wrongCode = stockResponse('sh600000', '600001', base)
  assert.throws(() => api.normalizeTencentIntraday(wrongCode, '1', '600000'), /code mismatch/)
  const badPrice = stockResponse('sh600000', '600000', { ...base, data: ['0930 0 1 2'] })
  assert.throws(() => api.normalizeTencentIntraday(badPrice, '1', '600000'), /price invalid/)
  const badTime = stockResponse('sh600000', '600000', { ...base, data: ['0960 100 1 2'] })
  assert.throws(() => api.normalizeTencentIntraday(badTime, '1', '600000'), /time invalid/)
})

test('intraday parser rejects impossible quote timestamps and unsupported securities', () => {
  const invalidTimestamp = stockResponse('sh600000', '600000', { date: '20261019', data: ['0930 100'] }, { 30: '20260230104530' })
  assert.throws(() => api.normalizeTencentIntraday(invalidTimestamp, '1', '600000'), /quote invalid/)
  assert.throws(() => api.normalizeTencentIntraday({}, '0', '800001'), /Unsupported/)
})

test('US intraday uses the US endpoint shape, local continuous session, quote clock and parser beticks', () => {
  const response = stockResponse('usAAPL', 'AAPL.OQ', {
    date: '20261016',
    data: ['0929 340 1', '0930 346.33 1', '1045 344.53 1', '1046 400 1', '1200 345.17 1', '1600 343.46 1'],
  }, { 4: '342.00', 30: '2026-10-16 10:45:02' })
  const result = api.normalizeTencentIntraday(response, '105', 'AAPL')
  assert.deepEqual(json(result), {
    rc: 0,
    data: {
      market: '105', code: 'AAPL', prePrice: 342,
      beticks: '34200|34200|57600|34200|57600',
      trends: ['2026-10-16 09:30,346.33,,', '2026-10-16 10:45,344.53,,'],
    },
  })
})

test('US intraday requires the matching exchange date and a known ticker identity', () => {
  const mismatched = stockResponse('usAAPL', 'AAPL.OQ', { date: '20261015', data: ['0930 346 1'] }, { 30: '2026-10-16 10:45:02' })
  assert.throws(() => api.normalizeTencentIntraday(mismatched, '106', 'AAPL'), /date mismatch/)
  const wrongTicker = stockResponse('usAAPL', 'AAPX.OQ', { date: '20261016', data: ['0930 346 1'] }, { 30: '2026-10-16 10:45:02' })
  assert.throws(() => api.normalizeTencentIntraday(wrongTicker, '107', 'AAPL'), /code mismatch/)
  assert.equal(api.buildTencentHistoryUrl('105', 'AAPL', { end: '2026-10-18' }), null)
  assert.throws(() => api.normalizeTencentHistory({}, '105', 'AAPL'), /Unsupported/)
})

test('A share and US Tencent responses pass through the app intraday parser contract', () => {
  const { parseIntraday } = serviceExports('intraday')
  const us = stockResponse('usAAPL', 'AAPL.OQ', {
    date: '20261016', data: ['0930 346.33 2363876', '0931 346.40 7892102', '1600 343.46 59946368'],
  }, { 4: '342.00', 30: '2026-10-16 16:00:02' })
  const parsedUs = parseIntraday(api.normalizeTencentIntraday(us, '105', 'AAPL'), 105)
  assert.equal(parsedUs.points.length, 3)
  assert.equal(parsedUs.points[0].x, 0)
  assert.equal(parsedUs.points[2].x, 390)
  assert.equal(parsedUs.previousClose, 342)

  const mainland = stockResponse('sh600000', '600000', {
    date: '20261019', data: ['0930 10.01 1 2', '1045 10.10 1 2'],
  }, { 4: '10.00' })
  const parsedMainland = parseIntraday(api.normalizeTencentIntraday(mainland, '1', '600000'), 1)
  assert.equal(parsedMainland.points.length, 2)
  assert.equal(parsedMainland.points[1].time, '10:45')
})

test('history URL requests 250 unadjusted daily bars ending at the supplied date', () => {
  const url = new URL(api.buildTencentHistoryUrl('1', '600000', { end: '2026-10-18' }))
  assert.equal(url.origin, 'https://proxy.finance.qq.com')
  assert.equal(url.pathname, '/ifzqgtimg/appstock/app/newfqkline/get')
  assert.equal(url.searchParams.get('param'), 'sh600000,day,,2026-10-18,250,')
  assert.equal(api.buildTencentHistoryUrl('116', '00700', { end: '2026-10-18' }), null)
  assert.throws(() => api.buildTencentHistoryUrl('1', '600000', { end: '2026-02-30' }), /end date/)
})

test('history parser validates dates and OHLC, returns canonical EastMoney rows with unknown fields empty', () => {
  const response = stockResponse('sh600000', '600000', null)
  response.data.sh600000.day = [
    ['2026-10-16', '98', '99', '100', '97'],
    ['2026-10-19', '99', '101', '102', '98'],
  ]
  const result = api.normalizeTencentHistory(response, '1', '600000')
  assert.deepEqual(json(result), {
    rc: 0,
    data: {
      market: '1', code: '600000',
      klines: ['2026-10-16,98,99,100,97,,,,,,', '2026-10-19,99,101,102,98,,,,,,'],
    },
  })
})

test('Tencent daily response passes through the six-month history parser contract', () => {
  const { parseHistory } = serviceExports('history')
  const response = stockResponse('sh600000', '600000', null)
  response.data.sh600000.day = [
    ['2026-04-20', '10.1', '10.2', '10.3', '10.0'],
    ['2026-10-16', '10.2', '10.3', '10.4', '10.1'],
  ]
  const normalized = api.normalizeTencentHistory(response, '1', '600000')
  const parsed = parseHistory(normalized, { start: '2026-04-01', end: '2026-10-18' })
  assert.deepEqual(json(parsed), [
    { date: '2026-04-20', close: 10.2 },
    { date: '2026-10-16', close: 10.3 },
  ])
})

test('history parser rejects mismatched security, impossible dates, invalid prices and impossible OHLC', () => {
  const make = (rows, quoteCode = '600000') => {
    const result = stockResponse('sh600000', quoteCode, null)
    result.data.sh600000.day = rows
    return result
  }
  assert.throws(() => api.normalizeTencentHistory(make([['2026-10-19', '1', '1', '1', '1']], '600001'), '1', '600000'), /code mismatch/)
  assert.throws(() => api.normalizeTencentHistory(make([['2026-02-30', '1', '1', '1', '1']]), '1', '600000'), /OHLC invalid/)
  assert.throws(() => api.normalizeTencentHistory(make([['2026-10-19', '0', '1', '1', '1']]), '1', '600000'), /OHLC invalid/)
  assert.throws(() => api.normalizeTencentHistory(make([['2026-10-19', '10', '11', '10', '9']]), '1', '600000'), /OHLC invalid/)
  assert.throws(() => api.normalizeTencentHistory(make([['2026-10-19', '10', '11', '12', '9'], ['2026-10-19', '10', '11', '12', '9']]), '1', '600000'), /OHLC invalid/)
})

function quoteText (symbol, { code = '600000', price = '10.25', previous = '10', change = '0.25', percent = '2.5', timestamp = '20261019104530', name = '不读取此名称' } = {}) {
  const fields = Array(33).fill('')
  fields[1] = name
  fields[2] = code
  fields[3] = price
  fields[4] = previous
  fields[30] = timestamp
  fields[31] = change
  fields[32] = percent
  return `v_${symbol}="${fields.join('~')}";`
}

test('quote URL batches supported symbols only, deduplicates and caps at 40 items', () => {
  assert.equal(api.buildTencentQuoteUrl([
    { market: '1', code: '600000' }, { market: '0', code: '000001' },
    { market: '116', code: '00700' }, { market: '1', code: '600000' },
  ]), 'https://qt.gtimg.cn/q=sh600000,sz000001')
  assert.equal(api.buildTencentQuoteUrl([{ market: '105', code: 'AAPL' }]), 'https://qt.gtimg.cn/q=usAAPL')
  assert.equal(api.buildTencentQuoteUrl([{ market: '116', code: '00700' }]), null)
  assert.throws(() => api.buildTencentQuoteUrl(Array.from({ length: 41 }, () => ({ market: '1', code: '600000' }))), /batch/)
})

test('quote parser ignores stock names and maps numeric Tencent fields to EastMoney fields', () => {
  const items = [{ market: '1', code: '600000' }, { market: '0', code: '000001' }]
  const response = `${quoteText('sh600000', { name: '###乱码也不依赖###' })}\n${quoteText('sz000001', { code: '000001', price: '12', previous: '11', change: '1', percent: '9.09' })}`
  const result = api.normalizeTencentQuotes(response, items)
  assert.deepEqual(json(result), {
    rc: 0,
    data: { diff: [
      { f2: 10.25, f3: 2.5, f4: 0.25, f12: '600000', f13: '1', f18: 10, timestamp: '20261019104530', suspended: false },
      { f2: 12, f3: 9.09, f4: 1, f12: '000001', f13: '0', f18: 11, timestamp: '20261019104530', suspended: false },
    ] },
  })
})

test('US quote accepts only an exact ticker with a known exchange suffix and local timestamp format', () => {
  const item = { market: '105', code: 'AAPL' }
  const result = api.normalizeTencentQuotes(quoteText('usAAPL', {
    code: 'AAPL.OQ', previous: '342', price: '343.46', change: '1.46', percent: '0.43', timestamp: '2026-10-16 16:00:02',
  }), [item])
  const [quote] = result.data.diff
  assert.equal(quote.f12, 'AAPL')
  assert.equal(quote.f13, '105')
  assert.equal(quote.f18, 342)
  assert.equal(quote.f2, 343.46)
  assert.equal(quote.f4, 1.46)
  assert.equal(quote.f3, 0.43)
  assert.throws(() => api.normalizeTencentQuotes(quoteText('usAAPL', { code: 'AAPX.OQ', timestamp: '2026-10-16 16:00:02' }), [item]), /mismatched/)
  assert.throws(() => api.normalizeTencentQuotes(quoteText('usAAPL', { code: 'AAPL.XY', timestamp: '2026-10-16 16:00:02' }), [item]), /mismatched/)
})

test('zero change values are preserved and a suspended quote displays the previous close', () => {
  const result = api.normalizeTencentQuotes(quoteText('sh600000', { price: '0', change: '0', percent: '0' }), [{ market: '1', code: '600000' }])
  const [quote] = result.data.diff
  assert.equal(quote.f2, 0)
  assert.equal(quote.f3, 0)
  assert.equal(quote.f4, 0)
  assert.equal(quote.f18, 10)
  assert.equal(quote.suspended, true)

  const liveZeroChange = api.normalizeTencentQuotes(quoteText('sh600000', { change: '0', percent: '0' }), [{ market: '1', code: '600000' }]).data.diff[0]
  assert.equal(liveZeroChange.f3, 0)
  assert.equal(liveZeroChange.f4, 0)
  assert.equal(liveZeroChange.suspended, false)
})

test('Tencent quote response passes through the app quote normalizer, including suspended fallback', () => {
  const { normalizeQuotes } = serviceExports('quotes')
  const item = { market: '105', code: 'AAPL', name: 'Apple' }
  const mapped = api.normalizeTencentQuotes(quoteText('usAAPL', {
    code: 'AAPL.OQ', price: '0', previous: '342', change: '0', percent: '0', timestamp: '2026-10-16 16:00:02',
  }), [item])
  const [quote] = normalizeQuotes(mapped, [item])
  assert.equal(quote.price, '342.00')
  assert.equal(quote.suspended, true)
  assert.equal(quote.available, true)
})

test('quote parser rejects missing rows, wrong codes, malformed numbers and impossible timestamps', () => {
  const items = [{ market: '1', code: '600000' }]
  assert.throws(() => api.normalizeTencentQuotes('', items), /missing or mismatched/)
  assert.throws(() => api.normalizeTencentQuotes(quoteText('sh600000', { code: '600001' }), items), /missing or mismatched/)
  assert.throws(() => api.normalizeTencentQuotes(quoteText('sh600000', { price: 'NaN' }), items), /numeric field/)
  assert.throws(() => api.normalizeTencentQuotes(quoteText('sh600000', { previous: '0' }), items), /numeric field/)
  assert.throws(() => api.normalizeTencentQuotes(quoteText('sh600000', { timestamp: '20260230104530' }), items), /timestamp invalid/)
})

test('quote parser treats the endpoint response as data and never evaluates executable text', () => {
  delete global.__tencentQuoteExecuted
  const body = `${quoteText('sh600000')};global.__tencentQuoteExecuted=true;`
  const result = api.normalizeTencentQuotes(body, [{ market: '1', code: '600000' }])
  assert.equal(result.data.diff.length, 1)
  assert.equal(global.__tencentQuoteExecuted, undefined)
})
