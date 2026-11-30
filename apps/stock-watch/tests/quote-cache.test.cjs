'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const path = require('node:path')
const root = path.resolve(__dirname, '../src')
function service(name, names) {
  const env = {createMarketFetch: native=>native,fetch:{},}
  vm.runInNewContext(fs.readFileSync(path.join(root, 'services', name + '.js'), 'utf8')
    .replace(/export (const|function) /g, '$1 ') + ';globalThis.api={' + names + '}', env)
  return env.api
}
const api = {
  ...service('account', 'POSITIONS_URL,POSITIONS_LAST_URL,sanitizePortfolio,parsePortfolioCache,parseResponse,parsePositions'),
  ...service('quotes', 'normalizeQuotes,splitQuotes,buildQuoteUrl'),
  ...service('session', 'readStoredValue')
}
const position = (market, code) => ({ info_type: 1, info_market: market, info_code: code, info_name: '证券' + code })
const portfolio = { curGroup: 1, groups: [
  { group_id: 1, group_type: 1, group_name: '一组', position: [position(1, '600000')] },
  { group_id: 2, group_type: 1, group_name: '二组', position: [position(1, '600000'), position(0, '000001')] },
  { group_id: 3, group_type: 1, group_name: '三组', position: [position(0, '600000')] }
] }
function mount() {
  const requests = [], store = { session_token: 'account-a' }
  const env = {createMarketFetch: native=>native,fetch:{}, ...api, module: { exports: {} }, router: {},
    storage: { get(o) { o.success(store[o.key] || '') }, set(o) { store[o.key] = o.value; if (o.success) o.success() }, delete(o) { delete store[o.key] } },
    fetch: { fetch(o) { requests.push(o) } }
  }
  const source = fs.readFileSync(path.join(root, 'pages/index/index.ux'), 'utf8').split('<script>')[1].split('</script>')[0]
    .replace(/^\s*import .*$/gm, '').replace('export default', 'module.exports =')
  vm.runInNewContext(source, env)
  const def = env.module.exports, page = Object.assign({}, def.private, def)
  Object.assign(page, { token: 'account-a', loggedIn: true, pageVisible: true, sessionReady: true, portfolio })
  page.applyGroup(1)
  function reply(index, rows) { requests[index].success({ code: 200, data: { data: { diff: rows } } }) }
  return { page, requests, store, reply }
}
const quote = (market, code, price = 10, change = 2) => ({ f13: market, f12: code, f14: '行情名称', f2: price, f3: change })

test('uncached group renders named placeholders immediately and overlapping symbols reuse quotes', () => {
  const x = mount()
  assert.equal(x.page.hasStocks, true)
  assert.equal(x.page.stocks[0].name, '证券600000')
  assert.equal(x.page.stocks[0].changeText, '--')
  x.reply(0, [quote(1, '600000')])
  x.page.nextGroup()
  assert.equal(x.page.stocks.length, 2)
  assert.equal(x.page.stocks[0].changeText, '+2.00%')
  assert.equal(x.page.stocks[1].name, '证券000001')
  assert.equal(x.page.stocks[1].changeText, '--')
  assert.equal(x.page.loading, true)
})

test('switching back retains prices before refresh and through network failure', () => {
  const x = mount()
  x.reply(0, [quote(1, '600000')])
  x.page.nextGroup()
  x.reply(1, [quote(1, '600000', 12, 3), quote(0, '000001', 8, -1)])
  x.page.previousGroup()
  assert.equal(x.page.stocks[0].price, '12.00')
  assert.equal(x.page.stocks[0].changeText, '+3.00%')
  x.requests[2].fail()
  assert.equal(x.page.stocks[0].price, '12.00')
  assert.equal(x.page.stocks[0].changeText, '+3.00%')
  assert.equal(x.page.hasStocks, true)
})

test('missing rows and partial fields preserve valid cached values without market collisions', () => {
  const x = mount()
  x.reply(0, [quote(1, '600000')])
  x.page.refreshQuotes()
  x.reply(1, [])
  assert.equal(x.page.stocks[0].price, '10.00')
  x.page.refreshQuotes()
  x.reply(2, [quote(1, '600000', 11, '--')])
  assert.equal(x.page.stocks[0].price, '11.00')
  assert.equal(x.page.stocks[0].changeText, '+2.00%')
  x.page.previousGroup()
  assert.equal(x.page.stocks[0].id, '0.600000')
  assert.equal(x.page.stocks[0].changeText, '--')
})

test('obsolete responses cannot overwrite cache or selected group', () => {
  const x = mount()
  x.page.nextGroup()
  x.reply(1, [quote(1, '600000', 20, 4), quote(0, '000001')])
  x.reply(0, [quote(1, '600000', 1, -9)])
  assert.equal(x.page.groupId, 2)
  assert.equal(x.page.stocks[0].price, '20.00')
  x.page.previousGroup()
  assert.equal(x.page.stocks[0].price, '20.00')
})

test('logout and token change clear all account quote cache', () => {
  for (const mode of ['logout', 'token']) {
    const x = mount()
    x.reply(0, [quote(1, '600000')])
    assert.equal(Object.keys(x.page.quoteCache).length, 1)
    if (mode === 'logout') x.page.clearSession()
    else { x.store.session_token = 'account-b'; x.page.restoreSession() }
    assert.equal(Object.keys(x.page.quoteCache).length, 0)
    assert.equal(x.page.stocks.length, 0)
  }
})


test('same-group refresh preserves page, shrinking groups clamp and switching resets', () => {
  const x = mount()
  x.page.portfolio = JSON.parse(JSON.stringify(portfolio))
  x.page.portfolio.groups[0].position = Array.from({length: 30}, (_, i) => position(1, String(600000 + i)))
  x.page.applyGroup(1, false)
  x.page.stockPage = 2
  x.page.applyGroup(1, false)
  assert.equal(x.page.stockPage, 2)
  x.page.portfolio.groups[0].position.length = 15
  x.page.applyGroup(1, false)
  assert.equal(x.page.stockPage, 1)
  x.page.applyGroup(2, false)
  assert.equal(x.page.stockPage, 0)
})
