// Node verification entrypoint. App pages import only their relevant factory,
// avoiding chart parsers and chart adapters in the Home page's VM.
import { createMarketFetch as createQuoteFetch } from './quote-fetch'
import { createMarketFetch as createChartFetch } from './chart-fetch'
export function createMarketFetch (nativeFetch) {
  const quote = createQuoteFetch(nativeFetch)
  const chart = createChartFetch(nativeFetch)
  return {fetch:function (options) {
    return options.url.indexOf('/api/qt/ulist.np/get?') >= 0 ? quote.fetch(options) : chart.fetch(options)
  }}
}
