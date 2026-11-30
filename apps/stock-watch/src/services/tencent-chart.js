import { tencentSymbol, US_MARKETS, validDate, quoteTimestamp, matchesQuoteCode, positivePrice, finiteNumber } from './tencent-common'

const TENCENT_INTRADAY_ENDPOINT = 'https://web.ifzq.gtimg.cn/appstock/app/minute/query'
const TENCENT_HISTORY_ENDPOINT = 'https://proxy.finance.qq.com/ifzqgtimg/appstock/app/newfqkline/get'

function responseBody (response) {
  let body = response
  if (body && typeof body.data === 'string') body = body.data
  if (typeof body === 'string') body = JSON.parse(body)
  // Fetch helpers wrap the JSON payload in { data, status } while callers and
  // parser tests may pass the payload directly.
  if (body && body.data && body.data.code !== undefined) body = body.data
  if (!body || body.code !== 0 || !body.data || typeof body.data !== 'object') {
    throw new Error('Tencent quote payload unavailable')
  }
  return body
}

function quoteFor (response, symbol, code) {
  const body = responseBody(response)
  const stock = body.data[symbol]
  const quote = stock && stock.qt && stock.qt[symbol]
  if (!Array.isArray(quote) || !matchesQuoteCode(symbol, quote[2], code)) {
    throw new Error('Tencent security code mismatch')
  }
  return { body, stock, quote }
}

export function buildTencentIntradayUrl (market, code) {
  const symbol = tencentSymbol(market, code)
  if (!symbol) return null
  const id = String(market)
  const endpoint = (US_MARKETS.indexOf(id) >= 0)
    ? 'https://web.ifzq.gtimg.cn/appstock/app/UsMinute/query'
    : TENCENT_INTRADAY_ENDPOINT
  return `${endpoint}?code=${symbol}`
}

function parseMinuteRow (row, date, quoteTime, continuousSession) {
  const values = String(row).trim().split(/\s+/)
  if (values.length < 2 || !/^\d{4}$/.test(values[0])) throw new Error('Tencent intraday time invalid')
  const hour = Number(values[0].slice(0, 2))
  const minute = Number(values[0].slice(2, 4))
  if (hour > 23 || minute > 59) throw new Error('Tencent intraday time invalid')
  const time = `${values[0].slice(0, 2)}:${values[0].slice(2, 4)}`
  if (time > quoteTime) return null
  if (continuousSession) {
    if (time < '09:30' || time > '16:00') return null
  } else if (!((time >= '09:30' && time <= '11:30') || (time >= '13:00' && time <= '15:00'))) return null
  const close = positivePrice(values[1])
  if (close === null) throw new Error('Tencent intraday price invalid')
  return { date, time, close }
}

export function normalizeTencentIntraday (response, market, code) {
  const symbol = tencentSymbol(market, code)
  if (!symbol) throw new Error('Unsupported Tencent security')
  const { stock, quote } = quoteFor(response, symbol, code)
  const timestamp = quoteTimestamp(quote[30])
  const previousClose = positivePrice(quote[4])
  if (!timestamp || previousClose === null) throw new Error('Tencent intraday quote invalid')

  const day = stock.data
  if (!day || !validDate(day.date) || validDate(day.date) !== timestamp.date || !Array.isArray(day.data) || !day.data.length) {
    throw new Error('Tencent intraday date mismatch')
  }
  const pointsByTime = Object.create(null)
  day.data.forEach((row) => {
    const point = parseMinuteRow(row, timestamp.date, timestamp.time, (US_MARKETS.indexOf(String(market)) >= 0))
    if (point) pointsByTime[point.time] = point
  })
  const points = Object.keys(pointsByTime).sort().map((time) => pointsByTime[time])
  if (!points.length) throw new Error('Tencent intraday has no current-session prices')

  return {
    rc: 0,
    data: {
      market: String(market),
      code: String(code),
      prePrice: previousClose,
      ...((US_MARKETS.indexOf(String(market)) >= 0) ? { beticks: '34200|34200|57600|34200|57600' } : {}),
      trends: points.map((point) => `${point.date} ${point.time},${point.close},,`),
    },
  }
}

export function buildTencentHistoryUrl (market, code, window) {
  if ((US_MARKETS.indexOf(String(market)) >= 0)) return null
  const symbol = tencentSymbol(market, code)
  if (!symbol) return null
  const end = window && validDate(window.end)
  if (!end) throw new Error('Invalid Tencent history end date')
  const param = `${symbol},day,,${end},250,`
  return `${TENCENT_HISTORY_ENDPOINT}?param=${encodeURIComponent(param)}`
}

export function normalizeTencentHistory (response, market, code) {
  if ((US_MARKETS.indexOf(String(market)) >= 0)) throw new Error('Unsupported Tencent history market')
  const symbol = tencentSymbol(market, code)
  if (!symbol) throw new Error('Unsupported Tencent security')
  const { stock, quote } = quoteFor(response, symbol, code)
  if (!Array.isArray(quote)) throw new Error('Tencent history quote invalid')
  const rows = stock.day
  if (!Array.isArray(rows) || !rows.length) throw new Error('Tencent history unavailable')

  let previousDate = ''
  const klines = rows.map((row) => {
    if (!Array.isArray(row) || row.length < 5) throw new Error('Tencent history row incomplete')
    const date = validDate(row[0])
    const values = row.slice(1, 5).map(finiteNumber)
    const [open, close, high, low] = values
    if (!date || values.some((value) => value === null || value <= 0) ||
      high < Math.max(open, close) || low > Math.min(open, close) || high < low || date <= previousDate) {
      throw new Error('Tencent history OHLC invalid')
    }
    previousDate = date
    return `${date},${open},${close},${high},${low},,,,,,`
  })

  return {
    rc: 0,
    data: { market: String(market), code: String(code), klines },
  }
}
