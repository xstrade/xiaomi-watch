import { marketInfo, eastmoneySources, createMarketTransport } from './market-transport'
import { normalizeQuotes } from './quotes'
import { tencentSymbol } from './tencent-common'
import { buildTencentQuoteUrl, normalizeTencentQuotes } from './tencent-quote'

function validate (body, info) {
  if (body.rc !== undefined && body.rc !== 0) throw new Error('Quote unavailable')
  const rows = normalizeQuotes(body, info.items)
  const available = rows.some(function (row) { return row.available || row.change !== null })
  const diff = body.data && body.data.diff
  if (!available && diff && Object.keys(diff).length) throw new Error('Invalid quote rows')
  return available
}
export function createMarketFetch (nativeFetch) {
  const transport = createMarketTransport(nativeFetch)
  return {fetch:function (options) {
    const info = marketInfo(options.url)
    if (!info || info.type !== 'quote') return nativeFetch.fetch(options)
    const list = eastmoneySources(options.url)
    const supported = info.items.filter(function (item) { return tencentSymbol(item.market,item.code) })
    if (supported.length) list.splice(2,0,{id:'tencent',url:buildTencentQuoteUrl(supported),responseType:'text',convert:function (raw) {return normalizeTencentQuotes(raw,supported)}})
    const scope = 'quote:' + info.items.map(function (item) { return item.market + '.' + item.code }).sort().join(',')
    return transport.run(options,list,function (body) {return validate(body,info)},scope)
  }}
}
