export const US_MARKETS = ['105', '106', '107']
const US_EXCHANGE_SUFFIXES = ['.OQ', '.N', '.A', '.AM', '.PK', '.OB', '.P']

function symbolCode (value) {
  return /^\d{6}$/.test(String(value || ''))
}

export function tencentSymbol (market, code) {
  const id = String(market)
  const stockCode = String(code || '')
  if (/^[01]$/.test(id) && symbolCode(stockCode)) {
    // EastMoney market 0 also includes Beijing listings; Tencent's sz prefix
    // must not be used for those securities.
    if (id === '0' && /^(?:4|8|92)/.test(stockCode)) return null
    return `${id === '1' ? 'sh' : 'sz'}${stockCode}`
  }
  if ((US_MARKETS.indexOf(id) >= 0) && /^[A-Za-z][A-Za-z0-9.-]{0,14}$/.test(stockCode)) {
    return `us${stockCode.toUpperCase()}`
  }
  return null
}

export function validDate (value) {
  const text = String(value || '').replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null
  const time = Date.parse(`${text}T00:00:00Z`)
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== text) return null
  return text
}

export function quoteTimestamp (value) {
  const text = String(value || '')
  const match = /^(\d{4}-\d{2}-\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(text)
  const compact = /^(\d{8})(\d{2})(\d{2})(\d{2})$/.exec(text)
  if (!match && !compact) return null
  const date = validDate(match ? match[1] : compact[1])
  const hour = Number(match ? match[2] : compact[2])
  const minute = Number(match ? match[3] : compact[3])
  const second = Number(match ? match[4] : compact[4])
  if (!date || hour > 23 || minute > 59 || second > 59) return null
  return { date, time: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`, value: text }
}

export function matchesQuoteCode (symbol, providerCode, requestedCode) {
  const actual = String(providerCode || '').toUpperCase()
  const expected = String(requestedCode || '').toUpperCase()
  if (symbol.slice(0, 2) === 'us') {
    if (actual === expected) return true
    return US_EXCHANGE_SUFFIXES.some((suffix) => actual.slice(-suffix.length) === suffix && actual.slice(0, -suffix.length) === expected)
  }
  return actual === expected
}

export function positivePrice (value) {
  const number = finiteNumber(value)
  return number !== null && number > 0 ? number : null
}

export function finiteNumber (value) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(value))) return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}
