'use strict'
const { test }=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const vm=require('node:vm')
const path=require('node:path')
const root=path.resolve(__dirname,'../src')
function service(name,fields){
 const source=fs.readFileSync(path.join(root,'services',name+'.js'),'utf8')
   .replace(/export (const|function) /g,'$1 ')
   +'\n globalThis.result = {'+fields.join(',')+'}'
 const ctx={globalThis:{}}
 vm.runInNewContext(source,ctx)
 return ctx.globalThis.result
}
const api=service('account',['LOGIN_URL','POSITIONS_URL','POSITIONS_LAST_URL','sanitizePortfolio','parsePortfolioCache','parseResponse','parsePositions'])
const quotes=service('quotes',['buildQuoteUrl','normalizeQuotes','splitQuotes'])
const {readStoredValue}=service('session',['readStoredValue'])

test('Vela storage.get really returns a raw string; legacy wrapped data stays readable',()=>{
 assert.equal(readStoredValue('the-token'),'the-token')
 assert.equal(readStoredValue({data:'legacy-token'}),'legacy-token')
 assert.equal(readStoredValue(''),'')
 assert.equal(readStoredValue(null),'')
 assert.equal(readStoredValue({unrelated:'oops'}),'')
})

function system(options={}){
 const kv=Object.assign({},options.storage)
 const calls=[]
 const pages=[]
 const urls=[]
 const pending=[]
 const funcs={}
 const status={}
 let navigationCount=0
 const storage={
  get({key,success,fail}){
   calls.push(['storage.get',key])
   if(options.failRead && key==='session_token'){if(fail)fail('error',201);return}
   if(options.readbackEmpty && key==='session_token' && kv[key]){success('');return}
   success(kv[key]||'')
  },
  set({key,value,success,fail}){
   calls.push(['storage.set',key])
   if(options.failWrite && key==='session_token'){if(fail)fail('error',202);return}
   kv[key]=value
   if(success)success()
  },
  delete({key,success,fail}){
   calls.push(['storage.delete',key]); delete kv[key]
   if(success)success()
  }
 }
 const fetch={
  fetch(req){
   if(req.url===api.POSITIONS_LAST_URL){req.success({code:200,data:{status:'000',data:{stock:'test-stamp'}}});return}
   calls.push(['fetch',req.url])
   pending.push(req)
  }
 }
 const router={
  push({uri}){
    const from=pages[pages.length-1]
    if(from&&from.page.onHide)from.page.onHide()
    navigationCount++;mount(uri)
  },
  replace({uri}){
    const old=pages.pop()
    if(old&&old.page.onHide)old.page.onHide()
    if(old&&old.page.onDestroy)old.page.onDestroy()
    navigationCount++;mount(uri)
  },
  back(){
    const old=pages.pop()
    if(old&&old.page.onHide)old.page.onHide()
    if(old&&old.page.onDestroy)old.page.onDestroy()
    navigationCount++
    const previous=pages[pages.length-1]
    if(previous&&previous.page.onShow)previous.page.onShow()
  },
 }
 function mount(uri){
  const key=uri.replace(/^\/pages\//,'')
  const raw=fs.readFileSync(path.join(root,'pages',key,key+'.ux'),'utf8')
  const script=raw.split('<script>')[1].split('</script>')[0]
    .replace(/^\s*import .*$/gm,'')
    .replace('export default','module.exports =')
  const env={createMarketFetch: native=>native,fetch:{},
   module:{exports:{}},router,storage,fetch,readStoredValue,...api,
   LOGIN_URL:api.LOGIN_URL,POSITIONS_URL:api.POSITIONS_URL,
   parseResponse:api.parseResponse,parsePositions:api.parsePositions,
   buildQuoteUrl:quotes.buildQuoteUrl,normalizeQuotes:quotes.normalizeQuotes,splitQuotes:quotes.splitQuotes
  }
  vm.runInNewContext(script,env,{filename:key+'.ux'})
  const def=env.module.exports
  const page=Object.assign({},def.private,def)
  pages.push({uri,key,page})
  urls.push(uri)
  if(page.onInit)page.onInit()
  if(page.onShow)page.onShow()
  return page
 }
 return {
  kv,calls,pages,pending,urls,
  get navigationCount(){return navigationCount},
  get current(){return pages[pages.length-1].page},
  get pageName(){return pages[pages.length-1].key},
  start(){mount('/pages/index')},
  reply(response){
   assert.ok(pending.length,'expected a pending HTTP request')
   const req=pending.shift()
   req.success(response)
   return req
  },
  pop(){return pending.shift()}
 }
}
const envelope=(data)=>({code:200,data:{status:'000',data}})
const data={curGroup:1,groups:[{group_id:1,group_name:'测试组',group_type:1,
  position:[{info_type:1,info_market:1,info_code:'600000',info_name:'示例证券',info_sort:1}]}]}
const quote={code:200,data:{data:{diff:[{f13:1,f12:'600000',f14:'示例证券',f2:11,f3:1.24,f4:0.13,f18:10.86}]}}}

test('COMPLETE E2E: home -> login -> password -> POST -> store raw token -> home -> holdings -> quote -> settings -> refresh -> logout -> login',()=>{
 const app=system()
 app.start()
 assert.equal(app.pageName,'index')
 assert.equal(app.current.sessionReady,true)
 assert.equal(app.current.loggedIn,false)
 app.current.openLogin()
 assert.equal(app.pageName,'login')
 assert.equal(app.current.username,'')
 assert.equal(app.current.displayValue,'请输入账号')
 app.current.next()
 assert.equal(app.current.step,'account')
 assert.equal(app.pending.length,0)
 enterAccount(app.current)
 assert.equal(app.current.step,'password')
 app.current.edit()
 app.current.onComplete({detail:{content:'dummy-password-long'}})
 app.current.finishEditing()
 app.current.next()
 assert.equal(app.pending.length,1)
 assert.equal(app.pending[0].url,api.LOGIN_URL)
 const loginPayload=JSON.parse(app.pending[0].data)
 assert.equal(loginPayload.account,'dummy-account')
 assert.equal(loginPayload.password,'dummy-password-long')
 app.reply(envelope({token:'ephemeral-test-token'}))
 assert.equal(app.kv.session_token,'ephemeral-test-token')
 assert.equal(app.pageName,'index','login must be REPLACED by home, not reopened')
 assert.equal(app.current.loggedIn,true,'home must read the raw stored token')
 assert.equal(app.current.sessionReady,true)
 assert.equal(app.current.statusLabel,'正在同步')
 assert.equal(app.pending[0].url,api.POSITIONS_URL)
 app.reply(envelope(data))
 assert.match(app.pending[0].url,/push2\.eastmoney\.com/)
 app.reply(quote)
 assert.equal(app.current.stocks[0].code,'600000')
 assert.equal(app.current.stocks[0].price,'11.00')
 assert.equal(app.current.stocks[0].changeText,'+1.24%')
 assert.equal(app.current.statusLabel,'刚刚更新')

 app.current.openSettings()
 assert.equal(app.pageName,'settings')
 assert.equal(app.current.loggedIn,true,'tokenStored='+!!app.kv.session_token+' tokenRead='+!!app.current.token+' label='+app.current.accountLabel)
 app.current.syncWatchlist()
 assert.equal(app.pageName,'index')
 assert.equal(app.pending.length,1,'sync flag forces a single portfolio fetch')
 app.reply(envelope(data));app.reply(quote)
 assert.equal(app.current.stocks.length,1)
 app.current.openSettings()
 assert.equal(app.pageName,'settings')
 app.current.showLogoutConfirm();app.current.cancelLogout()
 assert.equal(app.kv.session_token,'ephemeral-test-token')
 app.current.showLogoutConfirm();app.current.logout()
 assert.equal(app.kv.session_token,undefined)
 assert.equal(app.pageName,'index')
 assert.equal(app.current.loggedIn,false)
 app.current.openLogin()
 assert.equal(app.pageName,'login')
 assert.equal(app.current.ready,true)
 assert.equal(app.current.exiting,false)
 assert.equal(app.current.username,'')
})

function enterAccount(page) {
 page.edit()
 page.onComplete({detail:{content:'dummy-account'}})
 page.finishEditing()
 page.next()
}

test('already logged-in user opening login route is replaced once, never looped',()=>{
 const app=system({storage:{session_token:'ready-token'}})
 app.start()
 assert.equal(app.pending.length,1)
 app.current.openLogin()
 assert.equal(app.pageName,'index')
 assert.equal(app.navigationCount,2)
 assert.equal(app.pending.length,2)
 // Old home replies cannot overwrite this new home.
 app.reply(envelope(data))
 assert.equal(app.current.stocks.length,0)
 app.reply(envelope(data))
 assert.equal(app.pending.length,1)
})
test('storage.set success but readback failure MUST NOT navigate to an unauthenticated home',()=>{
 const app=system({readbackEmpty:true})
 app.start();app.current.openLogin()
 enterAccount(app.current)
 app.current.edit()
 app.current.onComplete({detail:{content:'dummy-credential'}})
 app.current.finishEditing();app.current.next()
 app.reply(envelope({token:'saved-but-not-readable'}))
 assert.equal(app.pageName,'login')
 assert.equal(app.current.busy,false)
 assert.match(app.current.message,/读取失败/)
 assert.equal(app.navigationCount,1)
})
test('failed storage.set preserves password entry for retry and never redirects',()=>{
 const app=system({failWrite:true})
 app.start();app.current.openLogin()
 enterAccount(app.current)
 app.current.edit()
 app.current.onComplete({detail:{content:'dummy-credential'}})
 app.current.finishEditing();app.current.next()
 app.reply(envelope({token:'not-stored'}))
 assert.equal(app.pageName,'login')
 assert.equal(app.current.busy,false)
 assert.match(app.current.message,/无法保存/)
 assert.equal(app.kv.session_token,undefined)
})
test('multiple session reads cannot trigger multiple navigation replacements',()=>{
 const app=system({storage:{session_token:'cached-token'}})
 app.start();app.current.openLogin()
 const count=app.navigationCount
 assert.equal(app.pageName,'index')
 assert.equal(count,2)
 const home=app.current
 assert.equal(home.loggedIn,true)
})
