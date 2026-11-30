import { marketInfo, eastmoneySources, createMarketTransport } from './market-transport'
import { parseHistory } from './history'
import { parseIntraday } from './intraday'
import { tencentSymbol } from './tencent-common'
import { buildTencentIntradayUrl, normalizeTencentIntraday, buildTencentHistoryUrl, normalizeTencentHistory } from './tencent-chart'

function validate (body, info) {
  if (body.data && ((body.data.code !== undefined && String(body.data.code) !== info.code) || (body.data.market !== undefined && String(body.data.market) !== info.market))) throw new Error('Unexpected security')
  const points = info.type === 'intraday' ? parseIntraday(body, info.market).points : parseHistory(body, info.window)
  const raw = body.data && body.data[info.type === 'intraday' ? 'trends' : 'klines']
  if (!points.length && raw && raw.length) throw new Error('Invalid market rows')
  return points.length > 0
}
export function createMarketFetch (nativeFetch) {
  const transport = createMarketTransport(nativeFetch)
  return {fetch:function (options) {
    const info = marketInfo(options.url)
    if (!info || info.type === 'quote') return nativeFetch.fetch(options)
    const list = eastmoneySources(options.url)
    if (tencentSymbol(info.market,info.code)) {
      if (info.type === 'intraday') list.splice(2,0,{id:'tencent',url:buildTencentIntradayUrl(info.market,info.code),responseType:'text',convert:function (raw) {return normalizeTencentIntraday(raw,info.market,info.code)}})
      else {
        const url = buildTencentHistoryUrl(info.market,info.code,info.window)
        if (url) list.splice(2,0,{id:'tencent',url:url,responseType:'text',convert:function (raw) {return normalizeTencentHistory(raw,info.market,info.code)}})
      }
    }
    const scope = info.type + ':' + info.market + '.' + info.code
    return transport.run(options,list,function (body) {return validate(body,info)},scope)
  }}
}
