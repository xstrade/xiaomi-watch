import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {createRequire} from 'node:module'
const require = createRequire(import.meta.url)
const {prepareNavigation} = require('../prepare-navigation-probe.cjs')

test('navigation success waits for sanitized raw-string cache readback', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-navigation-cache-'))
  try {
    fs.cpSync(new URL('../../../apps/stock-watch/src', import.meta.url), root, {recursive:true})
    prepareNavigation(root)
    const home = fs.readFileSync(path.join(root, 'pages/index/index.ux'), 'utf8')
    const account = fs.readFileSync(path.join(root, 'services/account.js'), 'utf8')
    const service = await import('data:text/javascript;base64,' + Buffer.from(account).toString('base64'))
    const method = home.slice(home.indexOf('  ciLoadGrid () {'), home.indexOf('  ciNavigate () {'))
    let stored, readSuccess
    const logs = []
    const storage = {
      set({key,value,success}) { assert.equal(key,'ci_native_portfolio_cache'); stored = value; success() },
      get({key,success}) { assert.equal(key,'ci_native_portfolio_cache'); readSuccess = success }
    }
    const load = Function('storage','ciSanitizePortfolio','ciParsePortfolioCache','console',
      'return ({' + method + '}).ciLoadGrid')(storage,service.sanitizePortfolio,service.parsePortfolioCache,{info:msg=>logs.push(msg)})
    const page = {
      ciNavigationDone:false,
      applyGroup(id) { this.groupId=id; this.stocks=this.portfolio.groups.find(g=>g.group_id===id).position },
      nextGroup() { this.applyGroup(2) }, previousGroup() { this.applyGroup(1) }
    }
    load.call(page)
    assert.equal(page.stocks.length,14)
    assert.equal(page.ciNavigationDone,false)
    assert.doesNotMatch(stored,/CI_SENSITIVE|"cost"|"quantity"|"token"/)
    assert.throws(()=>readSuccess({data:stored}),/CI_CACHE_RAW_STRING_FAILED/)
    assert.equal(page.ciNavigationDone,false)
    readSuccess(stored)
    assert.equal(page.ciNavigationDone,true)
    assert.deepEqual(logs,['CI_NATIVE_GRID_GROUPS_OK','CI_NATIVE_PORTFOLIO_CACHE_OK','CI_NATIVE_SETTINGS_SYNC_HOME_OK'])
  } finally { fs.rmSync(root,{recursive:true,force:true}) }
})
