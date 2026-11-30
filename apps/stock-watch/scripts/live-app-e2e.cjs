#!/usr/bin/env node
'use strict'
// Secret-backed, real-HTTP app-flow test. Executes the *actual* .ux page
// methods in a simulated Vela runtime using the documented raw-string
// @system.storage behavior. It does NOT pretend to test physical button taps.
// No credentials, tokens, stock symbols, positions or raw HTTP bodies are logged.
const fs=require('node:fs')
const path=require('node:path')
const vm=require('node:vm')
const assert=require('node:assert/strict')

const account=process.env.STOCK_E2E_ACCOUNT
const password=process.env.STOCK_E2E_PASSWORD
if(!account || !password){
  console.error('[BLOCKED] GitHub Environment E2E Secrets unavailable')
  process.exit(1)
}
const loadService=require('./load-service.cjs')
const marketTransport=loadService('market-fetch')
const root=path.resolve(__dirname,'../src')
function service(name,fields){
  const raw=fs.readFileSync(path.join(root,'services',name+'.js'),'utf8')
    .replace(/export (const|function) /g,'$1 ')
  const env={globalThis:{}}
  vm.runInNewContext(raw+'\n globalThis.exports={'+fields.join(',')+'}',env)
  return env.globalThis.exports
}
const api=service('account',['LOGIN_URL','POSITIONS_URL','POSITIONS_LAST_URL','sanitizePortfolio','parsePortfolioCache','parseResponse','parsePositions'])
const market=service('quotes',['buildQuoteUrl','normalizeQuotes','splitQuotes'])
const history=service('history',['historyWindow','buildHistoryUrl','parseHistory','historyChart','sessionChart'])
const intraday=service('intraday',['buildIntradayUrl','parseIntraday'])
const session=service('session',['readStoredValue'])
const jar={}
const stack=[]
const inflight=new Set()
const requestCount={login:0,positions:0,last:0,quote:0,history:0,intraday:0}
let navigationCount=0
let failureStage='initialization'

function mark(label){ console.log('[PASS] '+label) }
function current(){return stack[stack.length-1].page}
function screen(){return stack[stack.length-1].name}
function guard(res,why){if(!res)throw new Error('Failed at '+failureStage+' ('+why+')')}

const storage={
  get({key,success}){if(success)success(jar[key] || '')},
  set({key,value,success}){jar[key]=value;if(success)success()},
  delete({key,success}){delete jar[key];if(success)success()}
}
const router={
  push({uri,params}){
    if(stack.length&&current().onHide)current().onHide()
    navigationCount++;open(uri,params)
  },
  replace({uri}){
    const old=stack.pop()
    if(old?.page?.onHide)old.page.onHide()
    if(old?.page?.onDestroy)old.page.onDestroy()
    navigationCount++;open(uri)
  },
  back(){
    const old=stack.pop()
    if(old?.page?.onHide)old.page.onHide()
    if(old?.page?.onDestroy)old.page.onDestroy()
    navigationCount++
    if(stack.length && current().onShow)current().onShow()
  }
}
function open(uri,params={}){
  const name=uri.replace(/^\/pages\//,'')
  guard(['index','login','settings','detail'].includes(name),'unexpected route')
  const raw=fs.readFileSync(path.join(root,'pages',name,name+'.ux'),'utf8')
  const source=raw.split('<script>')[1].split('</script>')[0]
    .replace(/^\s*import .*$/gm,'').replace('export default','module.exports =')
  const env={
    ...api, ...history, ...intraday, ...marketTransport, setTimeout(){return 1},clearTimeout(){}, module:{exports:{}},router,storage,fetch:fetchModule,
    readStoredValue:session.readStoredValue,
    LOGIN_URL:api.LOGIN_URL,POSITIONS_URL:api.POSITIONS_URL,
    parseResponse:api.parseResponse,parsePositions:api.parsePositions,
    buildQuoteUrl:market.buildQuoteUrl,normalizeQuotes:market.normalizeQuotes,
    splitQuotes:market.splitQuotes
  }
  vm.runInNewContext(source,env,{filename:name+'.ux'})
  const exported=env.module.exports
  const page=Object.assign({},exported.public,exported.private,exported,params)
  stack.push({name,page})
  if(page.onInit)page.onInit()
  if(page.onShow)page.onShow()
}
const fetchModule={
  fetch(req){
    guard(typeof req.url==='string' && req.url.startsWith('https://'),'https only')
    if(req.url===api.LOGIN_URL){
      guard(req.method==='POST','wrong login method')
      requestCount.login++
    }else if(req.url===api.POSITIONS_LAST_URL){
      guard(req.method==='GET' && !!req.header?.token,'missing cache check auth')
      requestCount.last++
    }else if(req.url===api.POSITIONS_URL){
      guard(req.method==='GET' && !!req.header?.token,'missing positions auth')
      requestCount.positions++
    }else{
      const url=new URL(req.url)
      guard(req.method==='GET' && !req.header?.token,'market requests must be public read-only')
      if(['push2his.eastmoney.com','push2.eastmoney.com','push2delay.eastmoney.com'].includes(url.hostname) && url.pathname==='/api/qt/stock/kline/get') {
        guard(url.searchParams.get('klt')==='101' && url.searchParams.get('fqt')==='0','daily close contract')
        requestCount.history++
      } else if(['push2his.eastmoney.com','push2.eastmoney.com','push2delay.eastmoney.com'].includes(url.hostname) && url.pathname==='/api/qt/stock/trends2/get') {
        guard(url.searchParams.get('ndays')==='1','single trading-day contract')
        requestCount.intraday++
      } else if(url.hostname==='web.ifzq.gtimg.cn' && ['/appstock/app/minute/query','/appstock/app/UsMinute/query'].includes(url.pathname)) {
        requestCount.intraday++
      } else if(url.hostname==='proxy.finance.qq.com' && url.pathname==='/ifzqgtimg/appstock/app/newfqkline/get') {
        guard(url.searchParams.get('param').endsWith(',250,'),'unadjusted daily fallback contract')
        requestCount.history++
      } else {
        guard((['push2his.eastmoney.com','push2.eastmoney.com','push2delay.eastmoney.com'].includes(url.hostname) && url.pathname==='/api/qt/ulist.np/get') || (url.hostname==='qt.gtimg.cn' && url.pathname.startsWith('/q=')),'unexpected external request')
        requestCount.quote++
      }
    }
    const job=(async()=>{
      const controller=new AbortController()
      const timer=setTimeout(()=>controller.abort(),18000)
      try{
        const headers={Accept:'application/json',...req.header}
        const response=await globalThis.fetch(req.url,{
          method:req.method||'GET', headers,
          body:req.data === undefined ? undefined : req.data,
          signal:controller.signal
        })
        const raw=await response.text()
        let body
        try{body=JSON.parse(raw)}catch{body=null}
        req.success?.({code:response.status,data:req.responseType==='text'?raw:body})
      }catch(error){
        req.fail?.({},-1)
      }finally{clearTimeout(timer)}
    })()
    inflight.add(job)
    job.finally(()=>inflight.delete(job))
  }
}
async function settle(){
  for(let i=0;i<25;i++){
    if(!inflight.size) return
    await Promise.all([...inflight])
  }
  throw new Error('HTTP callback chain did not settle')
}
async function flow(){
  failureStage='initial page'
  open('/pages/index')
  guard(screen()==='index' && current().loggedIn===false,'must begin logged out')
  current().openLogin()
  guard(screen()==='login','login page missing')
  failureStage='watch keyboard account entry'
  current().edit()
  const old=current().username
  for(let i=0;i<old.length;i++)current().onDelete()
  for(const char of account)current().onComplete({detail:{content:char}})
  current().finishEditing()
  current().next()
  guard(current().step==='password','must show password step')
  failureStage='watch keyboard password entry'
  current().edit()
  for(const char of password)current().onComplete({detail:{content:char}})
  current().finishEditing()
  current().next()
  guard(current().busy===true,'login request not dispatched')
  await settle()
  guard(requestCount.login===1,'unexpected login request count')
  guard(screen()==='index','login did not navigate to the home screen')
  guard(current().loggedIn && current().sessionReady,'home did not restore the token')
  guard(jar.session_token && typeof jar.session_token==='string','token was not persisted')
  guard(!stack.some(x=>x.name==='login'),'login page remained in history')
  mark('使用真实账号密码操作登录页、Token 保存及首页跳转')

  failureStage='real stock group and quotes'
  guard(requestCount.positions>=1,'portfolio not fetched')
  guard(current().loading===false,'portfolio did not settle')
  guard(current().statusLabel!=='同步失败','portfolio parser rejected data')
  if(current().symbols.length){
    guard(requestCount.quote>=1,'no market request')
    guard(current().stocks.length===current().symbols.length,'quote list missing rows')
  }else{
    guard(current().emptyTitle==='这个分组还没有股票','empty group not handled')
  }
  guard(requestCount.last>=1,'portfolio timestamp not checked')
  mark('真实持仓解析与自选行情渲染数据流')

  failureStage='stock history and cached group return'
  const home=current()
  {
    const target=home.symbols.find(s=>[0,1,116,105,106,107].includes(Number(s.market)))
    const openDetail=()=>target ? home.openStock(target.market+'.'+target.code) : router.push({uri:'/pages/detail',params:{market:'1',code:'600000',name:'市场行情'}})
    const previousGroup=home.groupId
    const savedRows=JSON.stringify(home.stocks)
    openDetail()
    guard(screen()==='detail','stock tap did not open history')
    await settle()
    guard(current().mode==='intraday' && requestCount.intraday>=1 && current().ready && current().pointCount>1,'real intraday unavailable')
    guard(current().chartViews.length===1 && current().chartOptions.xAxis.max>0 && current().firstDate==='09:30','intraday axis or line missing')
    current().switchChart();await settle()
    guard(current().mode==='history' && requestCount.history>=1 && current().ready && current().pointCount>1,'real daily history unavailable')
    guard(current().chartDatasets[0].data.length===current().pointCount,'chart dropped daily prices')
    guard(current().closeDate<=history.historyWindow(current().market).end,'unfinished daily bar included')
    current().goBack()
    guard(screen()==='index' && current().groupId===previousGroup,'history return lost group')
    guard(JSON.stringify(current().stocks)===savedRows,'history return blanked cached quotes')
    await settle()
    openDetail();await settle()
    guard(current().mode==='history' && current().ready,'last chart type not restored')
    current().goBack();await settle()
  }
  mark('真实分时和半年走势、图表类型记忆、详情返回与即时缓存行情')

  failureStage='persistent group cache and unchanged version'
  const firstPortfolio=current().portfolio
  const savedPositions=requestCount.positions
  const savedLast=requestCount.last
  const storedStamp=current().portfolioStamp
  guard(typeof storedStamp==='string' && storedStamp.length>0,'real stock timestamp missing')
  current().onHide()
  open('/pages/index')
  await settle()
  guard(requestCount.last===savedLast+1,'recreated home did not check timestamp')
  guard(current().portfolio && current().loggedIn && !current().loading,'cached home failed')
  if(String(current().portfolioStamp)===String(storedStamp)) {
    guard(requestCount.positions===savedPositions,'unchanged stock timestamp refetched positions')
    guard(JSON.stringify(current().portfolio)===JSON.stringify(firstPortfolio),'cache contents changed without new version')
  } else {
    guard(requestCount.positions===savedPositions+1,'new stock timestamp did not fetch positions')
  }
  mark('重新创建首页读取持久缓存、检查真实更新时间并按版本决定分组请求')

  failureStage='settings & watch data controls'
  current().openSettings()
  guard(screen()==='settings'&&current().loggedIn,'settings did not read raw storage token')
  current().syncWatchlist()
  guard(screen()==='index','settings sync did not return home')
  await settle()
  guard(current().loggedIn&&!current().loading,'refresh lost session')
  guard(requestCount.positions>=2,'settings refresh did not refetch positions')
  current().refreshQuotes()
  await settle()
  guard(!current().loading,'manual refresh stuck')
  mark('进入设置、同步自选和手动刷新行情')

  failureStage='logout lifecycle'
  current().openSettings()
  guard(screen()==='settings','settings reopen failed')
  current().showLogoutConfirm()
  guard(current().confirmLogout,'logout confirmation missing')
  current().cancelLogout()
  guard(!current().confirmLogout && !!jar.session_token,'cancelled logout affected session')
  current().showLogoutConfirm()
  current().logout()
  guard(screen()==='index','logout did not return home')
  guard(current().loggedIn===false && !jar.session_token,'logout failed to clear raw session')
  current().openLogin()
  guard(screen()==='login'&&current().ready,'new login after logout is broken')
  mark('退出确认、取消、真正退出与重新进入登录页')
  guard(navigationCount<16,'navigation loop detected')
  console.log('READ_ONLY_WATCH_APP_FLOW_E2E_PASSED')
}

flow().catch(error=>{
  const message=error instanceof Error?error.message:'unknown'
  // Error messages are authored within this test and contain no request bodies.
  const safe=message.replace(/https?:\/\/\S+/g,'[URL]').slice(0,140)
  console.error('[FAIL] '+failureStage+': '+safe)
  process.exitCode=1
})
