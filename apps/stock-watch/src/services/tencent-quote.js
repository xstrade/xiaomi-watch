import { tencentSymbol, quoteTimestamp, matchesQuoteCode, finiteNumber } from './tencent-common'

const TENCENT_QUOTE_ENDPOINT = 'https://qt.gtimg.cn/q='
const MAX_QUOTE_BATCH = 40

export function buildTencentQuoteUrl (items) {
  if (!Array.isArray(items) || items.length > MAX_QUOTE_BATCH) throw new Error('Invalid Tencent quote batch')
  const symbols = []
  items.forEach((item) => {
    const symbol = item && tencentSymbol(item.market, item.code)
    if (symbol && !(symbols.indexOf(symbol) >= 0)) symbols.push(symbol)
  })
  return symbols.length ? `${TENCENT_QUOTE_ENDPOINT}${symbols.join(',')}` : null
}

function responseText (response) {
  if (typeof response === 'string') return response
  if (response && typeof response.data === 'string') return response.data
  throw new Error('Tencent quote response must be text')
}

function parseTencentQuoteText (response) {
  const text = responseText(response)
  const values = Object.create(null)
  const expression = /(?:^|[;\r\n])\s*v_((?:sh|sz)\d{6}|us[A-Za-z0-9.-]+)="([^"]*)"(?=\s*(?:;|$))/gi
  let match
  while ((match = expression.exec(text))) {
    const symbol = match[1].toUpperCase()
    if (Object.prototype.hasOwnProperty.call(values, symbol)) throw new Error('Duplicate Tencent quote row')
    values[symbol] = match[2].split('~')
  }
  return values
}

function quoteField (fields, index, { min = -Infinity, max = Infinity } = {}) {
  const value = finiteNumber(fields[index])
  if (value === null || value < min || value > max) throw new Error('Tencent quote numeric field invalid')
  return value
}

export function normalizeTencentQuotes (response, items) {
  if (!Array.isArray(items)) throw new Error('Invalid Tencent quote list')
  const rawQuotes = parseTencentQuoteText(response)
  const diff = []
  const seen = Object.create(null)
  items.forEach((item) => {
    const symbol = item && tencentSymbol(item.market, item.code)
    if (!symbol) return
    const id = `${String(item.market)}.${String(item.code)}`
    if (seen[id]) return
    seen[id] = true
    const fields = rawQuotes[symbol.toUpperCase()]
    if (!fields || fields.length <= 32 || !matchesQuoteCode(symbol, fields[2], item.code)) {
      throw new Error(`Tencent quote missing or mismatched: ${id}`)
    }
    const price = quoteField(fields, 3, { min: 0 })
    const previous = quoteField(fields, 4, { min: 0.000000001 })
    const change = quoteField(fields, 31)
    const percent = quoteField(fields, 32)
    const timestamp = quoteTimestamp(fields[30])
    if (!timestamp) throw new Error(`Tencent quote timestamp invalid: ${id}`)
    const suspended = price === 0 && change === 0 && percent === 0
    diff.push({
      f2: price,
      f3: percent,
      f4: change,
      f12: String(item.code),
      f13: String(item.market),
      f18: previous,
      timestamp: timestamp.value,
      suspended,
    })
  })
  return { rc: 0, data: { diff } }
}
