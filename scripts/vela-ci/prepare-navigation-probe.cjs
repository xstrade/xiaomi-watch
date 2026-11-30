#!/usr/bin/env node
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { prepareSession, replaceOnce, defaultRoot } = require('./prepare-session-probe.cjs')
function prepareNavigation(root = defaultRoot) {
  prepareSession(root, 'navigation')
  const hp = path.join(root, 'pages/index/index.ux')
  const sp = path.join(root, 'pages/settings/settings.ux')
  let home = fs.readFileSync(hp, 'utf8')
  let settings = fs.readFileSync(sp, 'utf8')
  home = replaceOnce(home, '<script>', "<script>\nimport { sanitizePortfolio as ciSanitizePortfolio, parsePortfolioCache as ciParsePortfolioCache } from '../../services/account'", 'Cache probe import')
  home = replaceOnce(home, '    pageVisible: false,', '    pageVisible: false,\n    ciReady: false,\n    ciNavigationStarted: false,\n    ciNavigationDone: false,', 'Home state')
  home = replaceOnce(home, '  onHide () {', `  onReady () {
    this.ciReady = true
    this.ciNavigate()
  },
  ciLoadGrid () {
    // Synthetic examples only; never use account holdings in screenshots.
    const names = Array.from({length:14}, function (_, i) { return i % 3 === 0 ? '较长示例股票名称' : '示例股票' })
    const positions = names.map(function (name, i) {
      return {info_type:1,info_market:1,info_code:String(900001+i),info_name:name,info_sort:i,cost:'CI_SENSITIVE_COST',quantity:'CI_SENSITIVE_QUANTITY',token:'CI_SENSITIVE_TOKEN'}
    })
    this.portfolio = {curGroup:1,groups:[
      {group_id:1,group_type:1,group_name:'测试一组',position:positions},
      {group_id:2,group_type:1,group_name:'测试二组',position:positions.slice(0,3)}
    ]}
    this.loading = false
    this.applyGroup(1)
    if (this.groupId !== 1 || this.stocks.length !== 14) throw new Error('CI_GRID_INITIAL_FAILED')
    this.nextGroup()
    if (this.groupId !== 2 || this.stocks.length !== 3) throw new Error('CI_GRID_NEXT_GROUP_FAILED')
    this.previousGroup()
    if (this.groupId !== 1 || this.stocks.length !== 14) throw new Error('CI_GRID_PREVIOUS_GROUP_FAILED')
    console.info('CI_NATIVE_GRID_GROUPS_OK')
    const self = this
    const serialized = JSON.stringify({version:1,stock:'ci-stock-v1',portfolio:ciSanitizePortfolio(this.portfolio)})
    if (/CI_SENSITIVE|"cost"|"quantity"|"token"/.test(serialized)) throw new Error('CI_CACHE_SENSITIVE_FIELDS')
    storage.set({
      key:'ci_native_portfolio_cache',value:serialized,
      success:function () {
        storage.get({
          key:'ci_native_portfolio_cache',
          success:function (raw) {
            if (typeof raw !== 'string' || raw !== serialized) throw new Error('CI_CACHE_RAW_STRING_FAILED')
            const cached = ciParsePortfolioCache(raw)
            if (!cached || cached.stock !== 'ci-stock-v1' || cached.portfolio.curGroup !== 1 ||
                cached.portfolio.groups.length !== 2 || cached.portfolio.groups[0].group_id !== 1 ||
                cached.portfolio.groups[1].group_id !== 2 || cached.portfolio.groups[0].position.length !== 14 ||
                cached.portfolio.groups[1].position.length !== 3 ||
                cached.portfolio.groups[0].position.some(function (p,i) { return p.info_code !== String(900001+i) || p.info_name !== names[i] })) {
              throw new Error('CI_CACHE_PORTFOLIO_ROUNDTRIP_FAILED')
            }
            console.info('CI_NATIVE_PORTFOLIO_CACHE_OK')
            self.ciNavigationDone = true
            console.info('CI_NATIVE_SETTINGS_SYNC_HOME_OK')
          },
          fail:function () { throw new Error('CI_CACHE_STORAGE_READ_FAILED') }
        })
      },
      fail:function () { throw new Error('CI_CACHE_STORAGE_WRITE_FAILED') }
    })
  },
  ciNavigate () {
    if (!this.ciReady || !this.loggedIn || this.ciNavigationDone) return
    const self = this
    storage.get({
      key: 'ci_route_phase',
      success: function (phase) {
        if (phase === 'settings-opened') {
          storage.get({
            key: 'stock_watch_sync_required',
            success: function (value) {
              if (value !== '1') { console.error('CI_SYNC_STORAGE_FLAG_NOT_SAVED'); return }
              self.ciLoadGrid()
            }
          })
          return
        }
        if (self.ciNavigationStarted) return
        self.ciNavigationStarted = true
        storage.set({
          key: 'ci_route_phase', value: 'settings-opened',
          success: function () {
            console.info('CI_NATIVE_HOME_PUSH_SETTINGS')
            router.push({uri:'/pages/settings'})
          }
        })
      }
    })
  },
  onHide () {`, 'Home onHide')
  home = replaceOnce(home,
    '  checkSyncNotice () {\n    // No production API access in this emulator fixture.\n    return',
    '  checkSyncNotice () {\n    this.ciNavigate()\n    return', 'Session sync fixture')
  // Override quotation transport only in this disposable package. Real group
  // parsing/navigation and the production template/computed rows remain intact.
  home = replaceOnce(home, '  refreshQuotes () {', `  refreshQuotes () {
    this.stocks = this.symbols.map(function (item, i) {
      return {id:item.market+'.'+item.code,name:item.name,code:item.code,price:'--',
        changeText:i%2 ? '-10.25%' : '+10.25%',color:i%2 ? '#35B27A' : '#E85C67'}
    })
    this.hasStocks = this.stocks.length > 0
    this.loading = false
    this.statusLabel = '测试数据'
    return
`, 'Quote fixture')
  const anchor = '  <div class="page">'
  home = replaceOnce(home, anchor, anchor + '\n    <div class="ci-route-success" if="{{loggedIn && sessionReady && ciNavigationDone}}"><text class="ci-route-text">设置同步通过</text></div>', 'Home root')
  home = replaceOnce(home, '</style>', `
.ci-route-success {position:absolute;left:242px;top:28px;width:108px;height:24px;background-color:#00EACF;border-radius:8px;align-items:center;justify-content:center;}
.ci-route-text {font-size:14px;color:#0E1116;font-weight:bold;}
</style>`, 'Navigation marker styles')
  settings = replaceOnce(settings, '  goBack () {', `  onReady () {
    this.ciReady = true
    this.ciSync()
  },
  ciSync () {
    if (!this.ciReady || !this.loggedIn || this.ciSyncStarted) return
    this.ciSyncStarted = true
    console.info('CI_NATIVE_SETTINGS_AUTH_OK')
    this.syncWatchlist()
  },
  goBack () {`, 'Settings goBack')
  settings = replaceOnce(settings, '    loggedIn: false,', '    loggedIn: false,\n    ciReady: false,\n    ciSyncStarted: false,', 'Settings state')
  const read = "        self.loggedIn = !!self.token\n        self.accountLabel = self.loggedIn ? '账户已连接' : '尚未登录'"
  settings = replaceOnce(settings, read, read + '\n        if (self.ciReady) self.ciSync()', 'Settings token read')
  fs.writeFileSync(hp, home)
  fs.writeFileSync(sp, settings)
}
module.exports = { prepareNavigation }
if (require.main === module) {
  prepareNavigation()
  console.log('Prepared isolated native navigation and four-column 14-stock grid fixture')
}
