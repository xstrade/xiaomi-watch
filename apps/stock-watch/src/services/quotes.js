// 保持与股票基金管家使用的东方财富行情协议一致。
export const ENDPOINT = 'https://push2.eastmoney.com/api/qt/ulist.np/get'
export const MAX_BATCH = 40
export function splitQuotes (items, size = MAX_BATCH) {
  if (!Array.isArray(items)) throw new Error('证券列表必须是数组')
  if (!Number.isInteger(size) || size < 1 || size > MAX_BATCH) throw new Error('批量大小错误')
  const result = []
  for (let i = 0; i < items.length; i += size) result.push(items.slice(i, i + size))
  return result
}
export function buildQuoteUrl (items) {
  if (!Array.isArray(items) || !items.length || items.length > MAX_BATCH) throw new Error('证券列表为空或超出批量上限')
  const ids = items.map(item => {
    const market = String(item.market)
    const code = String(item.code)
    if (!/^[0-9]+$/.test(market) || !/^[0-9A-Za-z]+$/.test(code)) throw new Error('证券代码不合法')
    return market + '.' + code
  })
  return ENDPOINT + '?invt=3&fltt=2&pi=0&pz=' + ids.length +
    '&ut=6d2ffaa6a585d612eda28417681d58fb' +
    '&fields=f2%2Cf3%2Cf4%2Cf12%2Cf13%2Cf14%2Cf18&po=1&secids=' + encodeURIComponent(ids.join(','))
}
function quoteNumber (value) {
  if (value === undefined || value === null || value === '' || value === '-' || value === '--') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}
export function normalizeQuotes (payload, items) {
  const diff = payload && payload.data && payload.data.diff
  const rows = Array.isArray(diff) ? diff : (diff && typeof diff === 'object' ? Object.keys(diff).map(k => diff[k]) : [])
  const byId = Object.create(null)
  rows.forEach(row => {
    if (!row || row.f12 == null || row.f13 == null) return
    byId[String(row.f13) + '.' + String(row.f12)] = row
  })
  return items.map(item => {
    const id = String(item.market) + '.' + String(item.code)
    const row = byId[id]
    if (!row) return {
      id, name: item.name || String(item.code), code: String(item.code),
      price: '--', change: null, changeText: '--', trend: 'flat', available: false
    }
    const rawPrice = quoteNumber(row.f2)
    const previous = quoteNumber(row.f18)
    const change = quoteNumber(row.f3)
    const amount = quoteNumber(row.f4)
    const suspended = rawPrice === 0 && change === 0 && amount === 0
    const price = suspended ? previous : rawPrice
    const validPrice = price !== null && price > 0
    const validChange = change !== null
    return {
      id, name: row.f14 || item.name || String(item.code), code: String(item.code),
      price: validPrice ? price.toFixed(price < 1 ? 3 : 2) : '--',
      change: validChange ? change : null,
      changeText: validChange ? (change > 0 ? '+' : '') + change.toFixed(2) + '%' : '--',
      trend: validChange ? (change > 0 ? 'up' : (change < 0 ? 'down' : 'flat')) : 'flat',
      suspended, available: validPrice
    }
  })
}
