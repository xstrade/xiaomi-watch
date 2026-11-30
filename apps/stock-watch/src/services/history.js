const HISTORY_ENDPOINT = 'https://push2his.eastmoney.com/api/qt/stock/kline/get'

function dateText (date) {
  return date.getUTCFullYear() + '-' + String(date.getUTCMonth() + 1).padStart(2, '0') + '-' + String(date.getUTCDate()).padStart(2, '0')
}

export function historyWindow (market, now) {
  const value = now === undefined ? Date.now() : Number(now)
  if (!isFinite(value)) throw new Error('Invalid date')
  const id = Number(market)
  // Fixed EST conservatively excludes an extra hour during US daylight saving.
  const hours = [105, 106, 107].indexOf(id) >= 0 ? -5 : [0, 1, 116].indexOf(id) >= 0 ? 8 : -12
  const local = new Date(value + hours * 3600000)
  const today = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()))
  const end = new Date(today.getTime() - 86400000)
  const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 6, 1))
  const lastDay = new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + 1, 0)).getUTCDate()
  monthStart.setUTCDate(Math.min(today.getUTCDate(), lastDay))
  return { start: dateText(monthStart), end: dateText(end) }
}

export function buildHistoryUrl (market, code, window) {
  const id = String(market)
  const symbol = String(code || '')
  if (!/^\d{1,3}$/.test(id) || Number(id) > 200 || !/^[a-zA-Z0-9]{1,16}$/.test(symbol)) throw new Error('Invalid symbol')
  if (!window || !validDate(window.start) || !validDate(window.end) || window.start > window.end) throw new Error('Invalid window')
  return HISTORY_ENDPOINT + '?secid=' + id + '.' + symbol + '&klt=101&fqt=0&lmt=250&beg=' + window.start.replace(/-/g, '') + '&end=' + window.end.replace(/-/g, '') + '&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61'
}

function validDate (value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value + 'T00:00:00Z')
  return isFinite(date.getTime()) && dateText(date) === value
}

export function parseHistory (response, window) {
  const body = typeof response === 'string' ? JSON.parse(response) : response
  if (!body || (body.rc !== undefined && body.rc !== 0)) throw new Error('History unavailable')
  if (body.data === null) return []
  if (!body.data || !Array.isArray(body.data.klines)) throw new Error('Invalid history')
  const byDate = {}
  body.data.klines.forEach(function (line) {
    if (typeof line !== 'string') return
    const fields = line.split(',')
    const day = fields[0]
    const close = Number(fields[2])
    if (!validDate(day) || day < window.start || day > window.end || !fields[2] || !isFinite(close) || close <= 0) return
    byDate[day] = { date: day, close: close }
  })
  return Object.keys(byDate).sort().map(function (day) { return byDate[day] })
}

export function historyChart (points) {
  if (!points.length) throw new Error('Empty history')
  const prices = points.map(function (point) { return point.close })
  const low = Math.min.apply(null, prices)
  const high = Math.max.apply(null, prices)
  const last = prices[prices.length - 1]
  const change = (last / prices[0] - 1) * 100
  const color = change > 0 ? '#E85C67' : change < 0 ? '#35B27A' : '#94A0B2'
  // Integer coordinates avoid loss of precision in the native chart renderer.
  const data = prices.map(function (price) { return high === low ? 500 : Math.round(100 + (price - low) / (high - low) * 800) })
  const digits = prices.some(function (price) { return Math.abs(price * 100 - Math.round(price * 100)) > 0.00001 }) ? 3 : 2
  return {
    offset: 0, width: 350,
    options: { xAxis: { min: 0, max: Math.max(1, points.length - 1), display: false }, yAxis: { min: 0, max: 1000, display: false }, series: { lineStyle: { width: '3px' } } },
    datasets: [{ strokeColor: color, data: data, gradient: false }],
    latest: last.toFixed(digits), low: low.toFixed(digits), high: high.toFixed(digits),
    change: (change > 0 ? '+' : '') + change.toFixed(2) + '%', color: color,
    firstDate: points[0].date.slice(5).replace('-', '/'), lastDate: points[points.length - 1].date.slice(5).replace('-', '/'),
    closeDate: points[points.length - 1].date, count: points.length
  }
}

// Native chart samples are indexed by elapsed trading minute. Interpolate only
// between observed quotes; an absent future minute never becomes a data point.
export function sessionChart (points, totalMinutes) {
  if (!Number.isInteger(totalMinutes) || totalMinutes <= 0 || totalMinutes > 390 || !Array.isArray(points) || !points.length) throw new Error('Invalid trading session')
  const observed = []
  points.forEach(function (point) {
    if (!point || !Number.isInteger(point.x) || point.x < 0 || point.x > totalMinutes || typeof point.close !== 'number' || !isFinite(point.close) || point.close <= 0 || !validDate(point.date)) throw new Error('Invalid session point')
    const previous = observed[observed.length - 1]
    if (previous && point.x < previous.x) throw new Error('Unordered session points')
    // Lunch boundaries can share an elapsed minute. The latest quote wins.
    if (previous && point.x === previous.x) observed[observed.length - 1] = point
    else observed.push(point)
  })
  const chart = historyChart(observed)
  const normalized = chart.datasets[0].data
  const data = [normalized[0]]
  for (let index = 1; index < observed.length; index++) {
    const span = observed[index].x - observed[index - 1].x
    for (let minute = 1; minute <= span; minute++) {
      data.push(Math.round(normalized[index - 1] + (normalized[index] - normalized[index - 1]) * minute / span))
    }
  }
  const firstX = observed[0].x
  chart.datasets[0].data = data
  chart.options.xAxis.max = Math.max(1, data.length - 1)
  chart.offset = 350 * firstX / totalMinutes
  // Keep the native LINE extent equal to its sample count: some Vela runtimes
  // scale to point count regardless of xAxis.max. Layout reserves the future.
  chart.width = 350 * (observed[observed.length - 1].x - firstX) / totalMinutes
  return chart
}
