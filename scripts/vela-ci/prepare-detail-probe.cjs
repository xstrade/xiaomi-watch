#!/usr/bin/env node
'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { replaceOnce, defaultRoot } = require('./prepare-session-probe.cjs')

const MODE_KEY = 'stock_watch_chart_type_v1'
const DETAIL = { market: '1', code: '900001', name: '六个月收盘走势' }

function fixtureKlines(now = Date.now()) {
  // Stay strictly inside the six-month window and before today's possibly
  // unfinished candle, independent of the runner's market timezone.
  const end = new Date(now - 2 * 86400000)
  const start = new Date(now - 190 * 86400000)
  const rows = []
  for (let day = start; day <= end; day = new Date(day.getTime() + 86400000)) {
    const weekday = day.getUTCDay()
    if (weekday === 0 || weekday === 6) continue
    const index = rows.length
    const date = day.toISOString().slice(0, 10)
    const close = 82 + index * 0.12 + Math.sin(index * 0.41) * 4.6
    const open = close - Math.cos(index * 0.37) * 0.65
    const high = Math.max(open, close) + 0.75
    const low = Math.min(open, close) - 0.7
    rows.push([
      date, open.toFixed(2), close.toFixed(2), high.toFixed(2), low.toFixed(2),
      '120000', (close * 120000).toFixed(2), '1.74', '0.36', '0.29', '0.42'
    ].join(','))
  }
  if (rows.length < 40) throw new Error('Detail fixture needs a representative six-month daily series')
  return rows
}

function fixtureIntraday(now = Date.now()) {
  const date = new Date(now).toISOString().slice(0, 10)
  return [
    date + ' 09:30,101.00',
    date + ' 09:31,101.45',
    date + ' 09:45,101.20',
    date + ' 10:05,102.10',
    date + ' 10:25,101.85',
    date + ' 10:45,102.75'
  ]
}

function prepareDetail(root = defaultRoot, now = Date.now()) {
  const manifestPath = path.join(root, 'manifest.json')
  const homePath = path.join(root, 'pages/index/index.ux')
  const detailPath = path.join(root, 'pages/detail/detail.ux')
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  if (manifest.package !== 'com.xstrade.watch.sessionprobe') throw new Error('Run after preparing the disposable navigation/session fixture')
  if (!manifest.router || !manifest.router.pages || !manifest.router.pages['pages/detail']) {
    throw new Error('Detail route must be registered before preparing its native probe')
  }

  let home = fs.readFileSync(homePath, 'utf8')
  let detail = fs.readFileSync(detailPath, 'utf8')
  if (!home.includes('ciNavigationDone') || !detail.includes('parseHistory(response.data, window)') ||
      !detail.includes("mode: 'intraday'") || !detail.includes('onTouchStart (event)')) {
    throw new Error('Expected navigation fixture and production chart-mode flow were not found')
  }

  const rows = fixtureKlines(now)
  const intraday = fixtureIntraday(now)
  const intradaySerialized = JSON.stringify(intraday)
  const compactDate = new Date(now).toISOString().slice(0, 10).replace(/-/g, '')
  detail = replaceOnce(detail, '<script>', `<script>
// Keep the same deterministic 135-point fixture, but create it in the
// disposable app at runtime so its 10KB serialized payload is not parsed as
// part of the page source during native module startup.
const ciHistoryRows = (${fixtureKlines.toString()})(${JSON.stringify(now)})
const ciIntradayRows = ${intradaySerialized}
let ciIntradayFetches = 0
let ciReentryScheduled = false
let ciEastMoneyIntradayFailures = 0
const ciNativeFetch = {
  fetch: function (options) {
    if (/klt=101/.test(options.url)) {
      if (!/fqt=0/.test(options.url) || !/\\bbeg=\\d{8}/.test(options.url) ||
          !/\\bend=\\d{8}/.test(options.url) || !/secid=1\\.900001/.test(options.url)) {
        throw new Error('CI_DETAIL_DAILY_CLOSE_REQUEST_INVALID')
      }
      console.info('CI_NATIVE_DETAIL_HISTORY_FETCH_OK')
      options.success({code:200,data:JSON.stringify({rc:0,data:{klines:ciHistoryRows}})})
      return
    }
    if (/trends2\\/get/.test(options.url)) {
      if (!/ndays=1/.test(options.url) || !/secid=1\\.900001/.test(options.url)) {
        throw new Error('CI_DETAIL_INTRADAY_REQUEST_INVALID')
      }
      ciEastMoneyIntradayFailures++
      options.fail({message:'CI injected EastMoney outage'},1000)
      return
    }
    if (/web\\.ifzq\\.gtimg\\.cn\\/appstock\\/app\\/minute\\/query\\?code=sh900001/.test(options.url)) {
      if (ciEastMoneyIntradayFailures < 2) throw new Error('CI_TENCENT_FALLBACK_BEFORE_EASTMONEY_FAILURE')
      ciIntradayFetches++
      const raw = {code:0,data:{sh900001:{
        data:{
          date:'${compactDate}',
          data:ciIntradayRows.map(function (row) {
            const fields = row.split(',')
            return fields[0].split(' ')[1].replace(':','') + ' ' + fields[1]
          })
        },
        qt:{sh900001:Array.from({length:31},function (_,i) {
          return i === 2 ? '900001' : i === 4 ? '100' : i === 30 ? '${compactDate}104500' : ''
        })}
      }}}
      options.success({code:200,data:raw})
      console.info('CI_NATIVE_DETAIL_INTRADAY_FETCH_OK')
      console.info('CI_NATIVE_MARKET_FALLBACK_OK')
      if (ciIntradayFetches === 1 && !ciReentryScheduled) {
        ciReentryScheduled = true
        // Give the smoke harness time to capture the fallback chart before
        // returning Home and verifying persisted mode on a fresh detail page.
        setTimeout(function () {
          storage.get({key:'stock_watch_chart_type_v1',success:function (value) {
            if (readStoredValue(value) !== 'intraday') throw new Error('CI_DETAIL_MODE_STORAGE_READBACK_FAILED')
            console.info('CI_NATIVE_DETAIL_MODE_STORAGE_READBACK_OK')
            storage.set({key:'ci_detail_reentry',value:'1',success:function () {
              router.back()
            },fail:function () { throw new Error('CI_DETAIL_REENTRY_FLAG_WRITE_FAILED') }})
          },fail:function () { throw new Error('CI_DETAIL_MODE_STORAGE_READ_FAILED') }})
        },15000)
      }
      return
    }
    throw new Error('CI_DETAIL_UNEXPECTED_REQUEST')
  }
}
`, 'Detail daily and intraday fixtures')
  detail = replaceOnce(detail,
    'const marketFetch = createMarketFetch(fetch)',
    'const marketFetch = createMarketFetch({ fetch: function (options) { return ciNativeFetch.fetch(options) } })',
    'Market failover fixture injection')

  // Make a missing persisted preference visible on reentry. The disposable
  // probe defaults to history; intraday must therefore come back from storage.
  detail = replaceOnce(detail, "    mode: 'intraday'", "    mode: 'history'", 'Reentry preference fallback')
  detail = replaceOnce(detail,
    '      self.modeRestored = true\n      self.showMode()',
    `      self.modeRestored = true
      if (readStoredValue(value) === 'history') console.info('CI_NATIVE_DETAIL_INITIAL_HISTORY_RESTORED')
      if (readStoredValue(value) === 'intraday') console.info('CI_NATIVE_DETAIL_REENTRY_INTRADAY_RESTORED')
      self.showMode()`, 'Preference readback marker')
  detail = replaceOnce(detail,
    '    this.ready = true',
    `    this.ready = true
    if (this.mode === 'history' && !this.ciSwipeScheduled) {
      this.ciSwipeScheduled = true
      const page = this
      console.info('CI_NATIVE_DETAIL_HISTORY_READY')
      setTimeout(function () {
        if (!page.active || page.mode !== 'history') return
        const start = {clientX:240,clientY:260,identifier:1}
        const end = {clientX:315,clientY:261,identifier:1}
        page.onTouchStart({detail:{touches:[start]}})
        page.onTouchEnd({detail:{changedTouches:[end]}})
        console.info('CI_NATIVE_DETAIL_PROGRAMMATIC_SWIPE_DISPATCHED')
      },15000)
    }
    if (this.mode === 'intraday') console.info('CI_NATIVE_DETAIL_INTRADAY_READY')`, 'Programmatic detail swipe')

  const done = '            self.ciNavigationDone = true\n            console.info(\'CI_NATIVE_SETTINGS_SYNC_HOME_OK\')'
  home = replaceOnce(home, done, `${done}
            if (!self.ciDetailScheduled) {
              self.ciDetailScheduled = true
              setTimeout(function () {
                storage.set({key:'${MODE_KEY}',value:'history',success:function () {
                  console.info('CI_NATIVE_DETAIL_INITIAL_HISTORY_SAVED')
                  router.push({uri:'/pages/detail',params:${JSON.stringify(DETAIL)}})
                  console.info('CI_NATIVE_DETAIL_ROUTE_PUSH')
                },fail:function () { throw new Error('CI_DETAIL_INITIAL_MODE_WRITE_FAILED') }})
              },20000)
            }`, 'Detail route schedule')
  home = replaceOnce(home, '    ciNavigationDone: false,', '    ciNavigationDone: false,\n    ciDetailScheduled: false,\n    ciReentryStarted: false,\n    ciReentryChecking: false,\n    ciReentryActive: false,', 'Detail schedule state')
  home = replaceOnce(home,
    '    this.restoreSession()\n  },\n  onReady () {',
    `    this.restoreSession()
    this.ciResumeDetail()
  },
  ciResumeDetail () {
    if (this.ciReentryStarted || this.ciReentryChecking) return
    const self = this
    this.ciReentryChecking = true
    storage.get({key:'ci_detail_reentry',success:function (value) {
      self.ciReentryChecking = false
      if (readStoredValue(value) !== '1' || self.ciReentryStarted) return
      self.ciReentryStarted = true
      self.ciReentryActive = true
      console.info('CI_NATIVE_DETAIL_REENTRY_HOME_VISIBLE')
      setTimeout(function () {
        console.info('CI_NATIVE_DETAIL_REENTRY_PUSH')
        router.push({uri:'/pages/detail',params:${JSON.stringify(DETAIL)}})
      },2500)
    },fail:function () { self.ciReentryChecking = false }})
  },
  onReady () {`, 'Home-owned detail reentry')
  home = replaceOnce(home,
    'if="{{loggedIn && sessionReady && ciNavigationDone}}"',
    'if="{{ciReentryActive || (loggedIn && sessionReady && ciNavigationDone)}}"',
    'Reentry home marker')

  fs.writeFileSync(homePath, home)
  fs.writeFileSync(detailPath, detail)
  return { rows: rows.length, intradayRows: intraday.length }
}

module.exports = { fixtureKlines, fixtureIntraday, prepareDetail }
if (require.main === module) {
  const result = prepareDetail()
  console.log('Prepared isolated history and intraday chart fixture (' + result.rows + ' daily, ' + result.intradayRows + ' minute samples)')
}
