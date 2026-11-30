#!/usr/bin/env node
'use strict'
// STRICTLY read-only production business test. It does NOT print request bodies,
// passwords, tokens, group names, symbols or portfolio data.
// The credentials must be supplied via masked GitHub Actions repository secrets.
const fs = require('node:fs')
const vm = require('node:vm')
const path = require('node:path')

const marketTransport = require('./load-service.cjs')('market-fetch')
const API = 'https://api.hqzs.top/apis'
const account = process.env.STOCK_E2E_ACCOUNT
const password = process.env.STOCK_E2E_PASSWORD
if (!account || !password) {
  console.error('Missing STOCK_E2E_ACCOUNT / STOCK_E2E_PASSWORD repository Secrets. No test request was sent.')
  process.exit(1)
}

const serviceFile = path.resolve(__dirname, '../src/services/account.js')
const quoteFile = path.resolve(__dirname, '../src/services/quotes.js')
function loadModule (file, names) {
  const content = fs.readFileSync(file, 'utf8')
    .replace(/export (const|function) /g, '$1 ')
  const sandbox = {module: {exports: {}}, URL, globalThis: {}}
  vm.runInNewContext(content + '\n globalThis.exported = {' + names.join(',') + '}', sandbox)
  return sandbox.globalThis.exported
}
const { parsePositions, LOGIN_URL, POSITIONS_URL, POSITIONS_LAST_URL } =
  loadModule(serviceFile, ['parsePositions','LOGIN_URL','POSITIONS_URL','POSITIONS_LAST_URL'])
const { buildQuoteUrl, normalizeQuotes } =
  loadModule(quoteFile, ['buildQuoteUrl','normalizeQuotes'])
const {historyWindow,buildHistoryUrl,parseHistory}=loadModule(path.resolve(__dirname,'../src/services/history.js'),['historyWindow','buildHistoryUrl','parseHistory'])
const {buildIntradayUrl,parseIntraday}=loadModule(path.resolve(__dirname,'../src/services/intraday.js'),['buildIntradayUrl','parseIntraday'])
if (LOGIN_URL !== API + '/account/login' ||
    POSITIONS_URL !== API + '/position/info?type=1' ||
    POSITIONS_LAST_URL !== API + '/position/info/last') {
  throw new Error('Built app API endpoints differ from the production contract')
}

function mark (name, success) {
  process.stdout.write('[' + (success ? 'PASS' : 'FAIL') + '] ' + name + '\n')
}
async function request (url, method, token, body, tries=1) {
  for (let i=0;i<tries;i++) {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 16000)
    try {
      const headers = {'Accept':'application/json','platform':'3'}
      if (token) headers.token = token
      if (body !== undefined) headers['Content-Type']='application/json'
      const res = await fetch(url, {
        method, headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal
      })
      if (res.status !== 200) throw new Error('HTTP_' + res.status)
      // Never log the body: successful /position/info contains the user's holdings.
      const text = await res.text()
      let env
      try { env = JSON.parse(text) } catch { throw new Error('INVALID_JSON') }
      if (!env || String(env.status) !== '000') {
        const status = env && typeof env.status === 'string' ? env.status : 'unknown'
        throw new Error('BUSINESS_STATUS_' + status.slice(0,12).replace(/[^a-zA-Z0-9]/g,''))
      }
      return env.data
    } catch (error) {
      if (i+1 >= tries) throw error
      await new Promise(resolve => setTimeout(resolve, 700))
    } finally { clearTimeout(timeout) }
  }
}
async function step (name, fn) {
  try {
    const result = await fn()
    mark(name,true)
    return result
  } catch (error) {
    // Do not print errors with request bodies, headers or secrets attached.
    const description = error && typeof error.message === 'string'
      ? error.message : 'unknown error'
    const safeCode = /^((HTTP_\d+)|(BUSINESS_STATUS_[a-zA-Z0-9]*)|(INVALID_JSON)|(This operation was aborted)|(fetch failed))$/.test(description)
      ? description : 'REQUEST_OR_ASSERTION_FAILED'
    process.stderr.write('[FAIL] ' + name + ': ' + safeCode + '\n')
    throw new Error('Real production API test failed at step: ' + name)
  }
}

async function main () {
  const login = await step('登录接口及 Token',async()=>{
    const data = await request(LOGIN_URL,'POST',null,{account,password})
    if (!data || typeof data.token !== 'string' || !data.token) throw new Error('TOKEN_MISSING')
    return data
  })
  const token = login.token
  await step('检查股票分组更新时间',async()=>{
    const data=await request(POSITIONS_LAST_URL,'GET',token,undefined,2)
    if(!data || !['string','number'].includes(typeof data.stock) || String(data.stock)==='')
      throw new Error('STOCK_TIMESTAMP_SCHEMA')
  })
  const positionData = await step('获取股票持仓与分组结构',async()=>{
    const response = await request(POSITIONS_URL,'GET',token,undefined,2)
    if (!response || !Array.isArray(response.groups) || !('curGroup' in response))
      throw new Error('PORTFOLIO_SCHEMA')
    // Exercise the *actual app's parser* against the real response.
    const parsed = parsePositions(response)
    if (!parsed || !Array.isArray(parsed.symbols)) throw new Error('PARSER_SCHEMA')
    return { response, parsed }
  })
  await step('用户股票分组接口',async()=>{
    const groups = await request(API+'/group/list?type=1','GET',token,undefined,2)
    if (!Array.isArray(groups)) throw new Error('GROUP_SCHEMA')
    return null
  })
  const selected = positionData.response.groups.find(g =>
    g && Number(g.group_type)===1 &&
    String(g.group_id)===String(positionData.response.curGroup)) ||
    positionData.response.groups.find(g=>g&&Number(g.group_type)===1)
  if (selected) {
    await step('单独读取一个股票分组',async()=>{
      const groupId=String(selected.group_id)
      if(!/^\d+$/.test(groupId)) throw new Error('INVALID_GROUP_ID')
      const data=await request(API+'/position/info/'+groupId,'GET',token,undefined,2)
      if(!data || !('position' in data)) throw new Error('GROUP_DETAIL_SCHEMA')
      return null
    })
  } else {
    mark('无股票分组，分组详情按空态处理',true)
  }
  await step('实时行情及备用源字段解析',async()=>{
    const symbol=positionData.parsed.symbols[0] ||
      {market:1,code:'600000',name:'样本证券'}
    const url=buildQuoteUrl([symbol])
    const result=await requestMarket(url)
    const quotes=normalizeQuotes(result,[symbol])
    if (!Array.isArray(quotes) || quotes.length!==1 || !quotes[0].id)
      throw new Error('QUOTE_SCHEMA')
    if (!quotes[0].available) throw new Error('QUOTE_UNAVAILABLE')
    return null
  })
  await step('近半年已完成日线与收盘价解析',async()=>{
    const window=historyWindow(1)
    const body=await requestMarket(buildHistoryUrl(1,'600000',window))
    const points=parseHistory(body,window)
    if(points.length<60 || points.some(p=>p.date<window.start || p.date>window.end || p.close<=0))
      throw new Error('HISTORY_SCHEMA')
    return null
  })
  await step('分时价格与固定完整交易时轴',async()=>{
    const chart=parseIntraday(await requestMarket(buildIntradayUrl(1,'600000')),1)
    if(chart.points.length<2 || chart.session.totalMinutes!==240 || chart.labels[1]!=='15:00' ||
       chart.points.some(p=>p.x<0 || p.x>240 || p.close<=0)) throw new Error('INTRADAY_SCHEMA')
    return null
  })
  console.log('READ_ONLY_BUSINESS_TEST_PASSED. Credentials, holdings and tokens were not logged.')
}
async function requestMarket(url) {
  const transport = marketTransport.createMarketFetch({fetch: function (options) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 12000)
    fetch(options.url,{method:'GET',signal:controller.signal})
      .then(async res => options.success({code:res.status,data:await res.text()}))
      .catch(() => options.fail({},1000)).finally(() => clearTimeout(timer))
  }})
  return new Promise((resolve,reject) => transport.fetch({url,method:'GET',responseType:'json',success:r=>resolve(r.data),fail:()=>reject(new Error('MARKET_SOURCES_UNAVAILABLE'))}))
}

main().catch(()=>{process.exitCode=1})
