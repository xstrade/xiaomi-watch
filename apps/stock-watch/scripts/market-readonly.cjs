#!/usr/bin/env node
'use strict'
// Public reference securities only. A forced EastMoney failure verifies that
// the backup uses real HTTP and real parsers; it is not a physical-watch test.
const assert = require('node:assert/strict')
const load = require('./load-service.cjs')
const { createMarketFetch } = load('market-fetch')
const { buildQuoteUrl, normalizeQuotes } = load('quotes')
const { buildIntradayUrl, parseIntraday } = load('intraday')
const { historyWindow, buildHistoryUrl, parseHistory } = load('history')
async function read (url, forceBackup) {
  const transport = createMarketFetch({ fetch: function (options) {
    if (forceBackup && /^https:\/\/[^/]+\.eastmoney\.com\//.test(options.url)) { options.fail({}, 1000); return }
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 10000)
    fetch(options.url, { method: 'GET', signal: controller.signal })
      .then(async r => options.success({code:r.status,data:await r.text()}))
      .catch(() => options.fail({},1000)).finally(() => clearTimeout(timer))
  }})
  return new Promise((resolve,reject) => transport.fetch({url,method:'GET',responseType:'json',success:r=>resolve(r.data),fail:()=>reject(new Error('Market sources unavailable'))}))
}
async function main () {
  for (const item of [{market:'1',code:'600000',label:'A 股'},{market:'105',code:'AAPL',label:'美股'}]) {
    for (const backup of [false,true]) {
      const q=normalizeQuotes(await read(buildQuoteUrl([item]),backup),[item])[0]
      assert.ok(q.available && Number(q.price)>0 && q.change!==null)
      console.log('[PASS] '+item.label+'实时价格与涨跌幅'+(backup?'（主源失败，真实腾讯备用）':''))
      const chart=parseIntraday(await read(buildIntradayUrl(item.market,item.code),backup),item.market)
      assert.ok(chart.points.length>1 && chart.previousClose>0)
      assert.equal(chart.labels[1],item.market==='1'?'15:00':'16:00')
      assert.ok(chart.points.every(p=>p.close>0 && p.date===chart.date && p.x>=0 && p.x<=chart.session.totalMinutes))
      console.log('[PASS] '+item.label+'分时价格、交易日与固定完整时轴'+(backup?'（主源失败，真实腾讯备用）':''))
    }
    const window=historyWindow(item.market)
    const points=parseHistory(await read(buildHistoryUrl(item.market,item.code,window),false),window)
    assert.ok(points.length>=60 && points.every(p=>p.date>=window.start && p.date<=window.end && p.close>0))
    console.log('[PASS] '+item.label+'半年未复权收盘价')
  }
  console.log('PUBLIC_MARKET_AND_BACKUP_READ_ONLY_PASSED')
}
main().catch(()=>{console.error('[FAIL] Public market and backup verification failed');process.exitCode=1})
