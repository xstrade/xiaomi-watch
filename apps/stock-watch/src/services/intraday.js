const INTRADAY_ENDPOINT = 'https://push2.eastmoney.com/api/qt/stock/trends2/get'

function marketSession (market) {
  const id = String(market)
  if (id === '0' || id === '1') return { start: '09:30', end: '15:00', totalMinutes: 240, periods: [[570, 690], [780, 900]] }
  if (id === '116') return { start: '09:30', end: '16:00', totalMinutes: 330, periods: [[570, 720], [780, 960]] }
  if (id === '105' || id === '106' || id === '107') return { start: '09:30', end: '16:00', totalMinutes: 390, periods: [[570, 960]] }
  throw new Error('Unsupported intraday market')
}

export function buildIntradayUrl (market, code) {
  marketSession(market)
  if (!/^[a-zA-Z0-9]{1,16}$/.test(String(code || ''))) throw new Error('Invalid symbol')
  return INTRADAY_ENDPOINT + '?secid=' + market + '.' + code + '&fields1=f1,f2,f3,f4,f5,f6,f7,f8,f9,f10,f11,f12,f13&fields2=f51,f53,f56,f58&iscr=0&iscca=0&ndays=1'
}

function timestamp (value) {
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(value)) return null
  const parsed = new Date(value.replace(' ', 'T') + ':00Z')
  if (!isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 16).replace('T', ' ') !== value) return null
  return parsed.getTime()
}

function price (value) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+(?:\.\d+)?$/.test(value))) return null
  const number = Number(value)
  return isFinite(number) && number > 0 ? number : null
}

function elapsed (minute, periods) {
  let offset = 0
  for (let i = 0; i < periods.length; i++) {
    const period = periods[i]
    if (minute >= period[0] && minute <= period[1]) return offset + minute - period[0]
    offset += period[1] - period[0]
  }
  return null
}

export function parseIntraday (response, market) {
  const session = marketSession(market)
  const body = typeof response === 'string' ? JSON.parse(response) : response
  if (!body || (body.rc !== undefined && body.rc !== 0)) throw new Error('Intraday unavailable')
  const result = { points: [], session: session, previousClose: null, labels: [session.start, session.end], date: '' }
  if (body.data === null) return result
  const data = body.data
  if (!data || !Array.isArray(data.trends)) throw new Error('Invalid intraday data')
  if (data.market !== undefined && String(data.market) !== String(market)) throw new Error('Unexpected intraday market')
  result.previousClose = price(data.prePrice) || price(data.preClose)
  const rows = []
  data.trends.forEach(function (line) {
    if (typeof line !== 'string') return
    const fields = line.split(',')
    const stamp = timestamp(fields[0])
    const close = price(fields[1])
    if (stamp !== null && close !== null) rows.push({ stamp: stamp, close: close })
  })
  rows.sort(function (a, b) { return a.stamp - b.stamp })
  if (!rows.length) return result
  let shift = 0
  if (['105', '106', '107'].indexOf(String(market)) >= 0) {
    // EastMoney US rows use China time (21:30/22:30 through the next day).
    // beticks describes that session; local 09:30 rows are also accepted.
    const ticks = String(data.beticks || '').split('|')
    let start = ticks.length === 5 ? Number(ticks[1]) / 60 : NaN
    if ([570, 1290, 1350].indexOf(start) < 0 || Number(ticks[2]) / 60 - start !== 390) {
      const first = new Date(rows[0].stamp)
      start = first.getUTCHours() * 60 + first.getUTCMinutes()
      if ([570, 1290, 1350].indexOf(start) < 0) throw new Error('Unknown US intraday timezone')
    }
    shift = start - 570
  }
  const byTime = {}
  rows.forEach(function (row) {
    const local = new Date(row.stamp - shift * 60000)
    const minute = local.getUTCHours() * 60 + local.getUTCMinutes()
    const x = elapsed(minute, session.periods)
    if (x === null) return
    const date = local.toISOString().slice(0, 10)
    const time = local.toISOString().slice(11, 16)
    byTime[date + ' ' + time] = { date: date, time: time, close: row.close, x: x }
  })
  const keys = Object.keys(byTime).sort()
  if (!keys.length) return result
  result.date = keys[keys.length - 1].slice(0, 10)
  result.points = keys.filter(function (key) { return key.slice(0, 10) === result.date }).map(function (key) { return byTime[key] })
  return result
}
