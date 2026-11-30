const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const path = require('node:path')
const root = path.resolve(__dirname, '../src')

function esm(name, fields) {
  const script = fs.readFileSync(path.join(root, 'services', name + '.js'), 'utf8')
    .replace(/export (const|function) /g,'$1 ')
    + '\n globalThis.exports = {' + fields.join(',') + '}'
  const ctx={globalThis:{}}
  vm.runInNewContext(script,ctx)
  return ctx.globalThis.exports
}
const account=esm('account',['LOGIN_URL','POSITIONS_URL','POSITIONS_LAST_URL','sanitizePortfolio','parsePortfolioCache','parseResponse','parsePositions'])
const session=esm('session',['readStoredValue'])
const quotes=esm('quotes',['buildQuoteUrl','normalizeQuotes','splitQuotes'])
const portfolio={
  curGroup:2,
  groups:[
    {group_id:1,group_type:1,isDefault:1,group_name:'主组',position:[]},
    {group_id:2,group_type:1,isDefault:0,group_name:'观察',position:[
      {info_type:1,info_code:'600000',info_market:1,info_name:'测试证券',info_sort:1},
      {info_type:1,info_code:'000001',info_market:0,info_name:'测试证券二',info_sort:2}
    ]}
  ]
}
const envelope=(data)=>({code:200,data:{status:'000',data}})
const market=(codes)=>({code:200,data:{data:{diff:codes.map(x=>({
  f12:String(x.code),f13:Number(x.market),f14:x.name||'测试',f2:10.5,f3:-1.0,f4:-0.1,f18:10.6
}))}}})

function mount (type, initial={}, options={}) {
  const source=fs.readFileSync(path.join(root,'pages',type,type+'.ux'),'utf8')
    .split('<script>')[1].split('</script>')[0]
    .replace(/^\s*import .*$/gm,'')
    .replace('export default','module.exports =')
  const store=Object.assign({},initial)
  const requests=[], route=[], saved=[]
  const env={createMarketFetch: native => native,
    module:{exports:{}},
    router:{push(v){route.push(['push',v.uri])},replace(v){route.push(['replace',v.uri])},back(){route.push(['back'])}},
    storage:{
      get({key,success,fail}){
        if(options.getFail){if(fail)fail({code:300});return}
        success(store[key]||'')
      },
      set({key,value,success,fail}){
        if(options.setFail){if(fail)fail({code:300});return}
        store[key]=value;saved.push(['set',key]);if(success)success()
      },
      delete({key,success,fail}){
        if(options.deleteFail){if(fail)fail({code:300});return}
        delete store[key];saved.push(['delete',key]);if(success)success()
      }
    },
    fetch:{fetch(opt){
      if(options.fetchThrow)throw new Error('network')
      if(opt.url===account.POSITIONS_LAST_URL&&!options.manualLast){opt.success(envelope({stock:'test-stamp'}));return}
      requests.push(opt)
    }},
    ...account,
    LOGIN_URL:account.LOGIN_URL,
    POSITIONS_URL:account.POSITIONS_URL,
    parseResponse:account.parseResponse,
    parsePositions:account.parsePositions,
    readStoredValue:session.readStoredValue,
    buildQuoteUrl:quotes.buildQuoteUrl,
    normalizeQuotes:quotes.normalizeQuotes,
    splitQuotes:quotes.splitQuotes
  }
  vm.runInNewContext(source,env,{filename:type+'.ux'})
  const definitions=env.module.exports
  const page=Object.assign({},definitions.private,definitions)
  const success=(index,value)=>{assert.ok(requests[index],'missing request '+index);requests[index].success(value)}
  const failure=(index,code=202)=>{assert.ok(requests[index]);requests[index].fail({message:'secret-free'},code)}
  return {page,store,requests,route,saved,success,failure}
}

test('home first visit without token: no network request and login card visible',()=>{
  const x=mount('index')
  x.page.onShow()
  assert.equal(x.page.sessionReady,true)
  assert.equal(x.page.loggedIn,false)
  assert.equal(x.requests.length,0)
  x.page.openLogin()
  assert.equal(x.route[0][1],'/pages/login')
})
test('saved token fetches positions exactly once and then quotes in stock-group order',()=>{
  const x=mount('index',{session_token:'safe-mock-token'})
  x.page.onShow()
  assert.equal(x.requests.length,1)
  assert.equal(x.requests[0].url,account.POSITIONS_URL)
  assert.equal(x.requests[0].method,'GET')
  assert.equal(x.requests[0].header.token,'safe-mock-token')
  assert.equal(x.requests[0].header.platform,'3')
  x.success(0,envelope(portfolio))
  assert.equal(x.requests.length,2)
  assert.equal(x.requests[1].method,'GET')
  assert.ok(x.requests[1].url.includes('push2.eastmoney.com'))
  const input=account.parsePositions(portfolio).symbols
  x.success(1,market(input))
  assert.equal(x.page.loading,false)
  assert.equal(x.page.stocks.length,2)
  assert.equal(x.page.stocks[0].code,'600000')
  assert.equal(x.page.stocks[0].changeText,'-1.00%')
  assert.equal(x.page.statusLabel,'刚刚更新')
  x.page.onShow()
  assert.equal(x.requests.length,2)
})
test('empty stock group shows a valid empty state without market requests',()=>{
  const x=mount('index',{session_token:'t'})
  x.page.onShow()
  x.success(0,envelope({curGroup:1,groups:[{group_id:1,group_type:1,position:null}]}))
  assert.equal(x.requests.length,1)
  assert.equal(x.page.loadedOnce,true)
  assert.equal(x.page.hasStocks,false)
  assert.equal(x.page.emptyTitle,'这个分组还没有股票')
})
test('failed position network request can retry on resume',()=>{
  const x=mount('index',{session_token:'t'})
  x.page.onShow()
  x.failure(0,202)
  assert.equal(x.page.loadedOnce,false)
  assert.equal(x.page.loading,false)
  assert.match(x.page.statusLabel,/202/)
  x.page.onShow()
  assert.equal(x.requests.length,2)
})
test('invalid position payload never launches EastMoney quote request',()=>{
  const x=mount('index',{session_token:'t'})
  x.page.onShow()
  x.success(0,envelope({unrelated:true}))
  assert.equal(x.page.loadedOnce,false)
  assert.equal(x.page.stocks.length,0)
  assert.equal(x.requests.length,1)
  assert.equal(x.page.statusLabel,'同步失败')
})
test('expired token clears session and cannot leave old holdings on screen',()=>{
  const x=mount('index',{session_token:'expired'})
  x.page.onShow()
  x.success(0,{code:401,data:{status:'401'}})
  assert.equal(x.page.loggedIn,false)
  assert.equal(x.page.token,'')
  assert.equal(x.store.session_token,undefined)
  assert.equal(x.page.hasStocks,false)
  assert.equal(x.page.stocks.length,0)
})
test('logout during an inflight position request ignores late responses',()=>{
  const x=mount('index',{session_token:'t'})
  x.page.onShow()
  x.page.clearSession()
  x.success(0,envelope(portfolio))
  assert.equal(x.page.stocks.length,0)
  assert.equal(x.requests.length,1)
  assert.equal(x.page.loggedIn,false)
})
test('switching to a different session rejects responses from the previous token',()=>{
  const x=mount('index',{session_token:'old'})
  x.page.onShow()
  x.store.session_token='new'
  x.page.onShow()
  assert.equal(x.requests.length,2)
  x.success(0,envelope(portfolio))
  assert.equal(x.page.symbols.length,0)
  x.success(1,envelope(portfolio))
  assert.equal(x.requests.length,3)
})
test('settings sync flag forces exactly one refresh after navigating home',()=>{
  const x=mount('index',{session_token:'t',stock_watch_sync_required:'1'})
  x.page.loadedOnce=true
  x.page.token='t'
  x.page.loggedIn=true
  x.page.onShow()
  assert.equal(x.store.stock_watch_sync_required,undefined)
  assert.equal(x.requests.length,1)
})
test('batch quotes preserve 43 securities and show placeholders on partial network error',()=>{
  const x=mount('index',{session_token:'t'})
  x.page.token='t'
  x.page.loggedIn=true
  x.page.sessionReady=true
  x.page.symbols=Array.from({length:43},(_,i)=>({
    market:1,code:String(i+600000),name:'测试'+i
  }))
  x.page.refreshQuotes()
  assert.equal(x.requests.length,1)
  assert.match(x.requests[0].url,/pz=40/)
  x.success(0,market(x.page.symbols.slice(0,40)))
  assert.equal(x.requests.length,2)
  x.failure(1,202)
  assert.equal(x.page.loading,false)
  assert.equal(x.page.stocks.length,43)
  assert.equal(x.page.stocks[42].price,'--')
  assert.equal(x.page.statusLabel,'部分行情不可用')
})
test('all quotes unavailable never invent a live price',()=>{
  const x=mount('index',{session_token:'t'})
  x.page.token='t';x.page.loggedIn=true
  x.page.symbols=[{market:1,code:'600000',name:'测试'}]
  x.page.refreshQuotes()
  x.success(0,{code:200,data:{data:{diff:[]}}})
  assert.equal(x.page.stocks[0].price,'--')
  assert.equal(x.page.statusLabel,'暂无有效行情')
})
test('home manual refresh while busy does not dispatch another fetch',()=>{
  const x=mount('index',{session_token:'t'})
  x.page.onShow()
  x.page.refreshQuotes()
  x.page.syncWatchlist()
  assert.equal(x.requests.length,1)
})
test('home unhandled HTTP failure still allows retry',()=>{
  const x=mount('index',{session_token:'t'},{fetchThrow:true})
  x.page.onShow()
  assert.equal(x.page.loadedOnce,false)
  assert.equal(x.page.loading,false)
  assert.equal(x.page.statusLabel,'连接失败')
})
test('settings shows login action when logged out',()=>{
  const x=mount('settings')
  x.page.onShow()
  assert.equal(x.page.loggedIn,false)
  x.page.syncWatchlist()
  assert.equal(x.route[0][1],'/pages/login')
})
test('settings refresh does not duplicate portfolio requests',()=>{
  const x=mount('settings',{session_token:'t'})
  x.page.onShow();x.page.syncWatchlist()
  assert.equal(x.requests.length,0)
  assert.equal(x.store.stock_watch_sync_required,'1')
  assert.equal(x.route[0][0],'back')
  assert.equal(x.page.busy,false)
})
test('settings refresh storage failure shows error and remains on page',()=>{
  const x=mount('settings',{session_token:'t'},{setFail:true})
  x.page.onShow();x.page.syncWatchlist()
  assert.equal(x.route.length,0)
  assert.equal(x.page.busy,false)
  assert.match(x.page.message,/无法保存|失败/)
})
test('settings exit requires confirmation; cancelling preserves token',()=>{
  const x=mount('settings',{session_token:'t'})
  x.page.onShow();x.page.showLogoutConfirm()
  assert.equal(x.page.confirmLogout,true)
  x.page.goBack()
  assert.equal(x.page.confirmLogout,false)
  assert.equal(x.store.session_token,'t')
  x.page.logout()
  assert.equal(x.store.session_token,'t')
})
test('confirmed logout clears token and sync flag and returns to home',()=>{
  const x=mount('settings',{session_token:'t',stock_watch_sync_required:'1'})
  x.page.onShow();x.page.showLogoutConfirm();x.page.logout()
  assert.equal(x.store.session_token,undefined)
  assert.equal(x.store.stock_watch_sync_required,undefined)
  assert.equal(x.page.loggedIn,false)
  assert.equal(x.route[0][0],'back')
})
test('logout storage failure remains logged in and allows retry',()=>{
  const x=mount('settings',{session_token:'t'},{deleteFail:true})
  x.page.onShow();x.page.showLogoutConfirm();x.page.logout()
  assert.equal(x.page.loggedIn,true)
  assert.equal(x.page.busy,false)
  assert.match(x.page.message,/失败/)
})
test('login keyboard handles deletion, empty field, and password min length',()=>{
  const x=mount('login')
  x.page.onShow()
  x.page.edit()
  x.page.onComplete({detail:{content:'dummy-account1'}})
  x.page.onDelete()
  assert.equal(x.page.username,'dummy-account')
  x.page.finishEditing()
  x.page.next()
  assert.equal(x.page.step,'password')
  x.page.edit()
  x.page.onComplete({detail:{content:'123'}})
  x.page.finishEditing()
  x.page.next()
  assert.equal(x.requests.length,0)
  assert.match(x.page.message,/至少6位/)
})
test('login failures never persist a token or leak supplied password',()=>{
  const x=mount('login')
  enterLoginAccount(x.page)
  x.page.edit()
  x.page.onComplete({detail:{content:'not-a-credential'}})
  x.page.finishEditing()
  x.page.next()
  assert.equal(x.requests[0].method,'POST')
  assert.equal(x.requests[0].responseType,'json')
  x.failure(0,202)
  assert.equal(x.page.busy,false)
  assert.equal(x.store.session_token,undefined)
  assert.equal(x.page.message,'连接失败（202）')
  assert.equal(x.page.message.includes('not-a-credential'),false)
})
test('successful login stores only session token and returns to watchlist',()=>{
  const x=mount('login')
  enterLoginAccount(x.page)
  x.page.edit()
  x.page.onComplete({detail:{content:'dummy-password'}})
  x.page.finishEditing();x.page.next()
  x.success(0,envelope({token:'test-session'}))
  assert.equal(x.page.password,'')
  assert.equal(x.store.session_token,'test-session')
  assert.equal(x.route[0][0],'replace')
  assert.equal(x.route[0][1],'/pages/index')
})
test('invalid login response does not store an unusable token',()=>{
  const x=mount('login')
  enterLoginAccount(x.page)
  x.page.edit()
  x.page.onComplete({detail:{content:'dummy-password'}})
  x.page.finishEditing();x.page.next()
  x.success(0,{code:200,data:{status:'500',message:'错误'}})
  assert.equal(x.page.busy,false)
  assert.equal(x.store.session_token,undefined)
  assert.match(x.page.message,/登录未成功/)
})

function enterLoginAccount(page) {
  page.onShow()
  page.edit()
  page.onComplete({detail:{content:'dummy-account'}})
  page.finishEditing()
  page.next()
}

test('group navigation switches quotes and rejects stale previous-group response',()=>{
 const x=mount('index',{session_token:'token'})
 x.page.onShow()
 x.success(0,envelope(portfolio))
 assert.equal(x.page.groupName,'观察')
 assert.equal(x.requests.length,2)
 x.page.previousGroup()
 assert.equal(x.page.groupName,'主组')
 assert.equal(x.page.stocks.length,0)
 x.success(1,market(account.parsePositions(portfolio).symbols))
 assert.equal(x.page.stocks.length,0)
 x.page.nextGroup()
 assert.equal(x.page.groupName,'观察')
 assert.equal(x.requests.length,3)
 x.success(2,market(account.parsePositions(portfolio).symbols))
 assert.equal(x.page.stocks.length,2)
})

test('portfolio cache first visit checks last before full portfolio and stores display fields atomically',()=>{
 const x=mount('index',{session_token:'cache-user'},{manualLast:true})
 x.page.onShow();assert.equal(x.requests[0].url,account.POSITIONS_LAST_URL)
 assert.equal(x.requests.length,1)
 x.success(0,envelope({stock:123}));assert.equal(x.requests[1].url,account.POSITIONS_URL)
 const input=JSON.parse(JSON.stringify(portfolio));input.groups[1].position[0].cost='private';input.token='private'
 x.success(1,envelope(input))
 const raw=x.store[x.page.groupMemoryKey+'_portfolio_v1'];const record=JSON.parse(raw)
 assert.equal(record.stock,'123');assert.equal(record.version,1);assert.ok(!raw.includes('private'));assert.ok(!raw.includes('cache-user'))
 assert.equal(x.requests.length,3)
})
test('cached portfolio is restored without duplicate quotes and unchanged last skips full request',()=>{
 const x=mount('index',{session_token:'cache-user'},{manualLast:true});x.page.onShow()
 x.success(0,envelope({stock:'one'}));x.success(1,envelope(portfolio))
 const y=mount('index',x.store,{manualLast:true});y.page.onShow()
 assert.equal(y.page.groupName,'观察');assert.equal(y.requests.length,1)
 assert.equal(y.requests[0].url,account.POSITIONS_LAST_URL)
 y.success(0,envelope({stock:'one'}));assert.equal(y.requests.length,2)
 assert.match(y.requests[1].url,/eastmoney/)
 y.success(1,market(y.page.symbols));y.page.onHide();y.page.onShow()
 assert.equal(y.requests[2].url,account.POSITIONS_LAST_URL)
 y.success(2,envelope({stock:'one'}));assert.match(y.requests[3].url,/eastmoney/)
})
test('changed timestamp refresh failure preserves old cache and next resume retries',()=>{
 const x=mount('index',{session_token:'cache-user'},{manualLast:true});x.page.onShow();x.success(0,envelope({stock:'one'}));x.success(1,envelope(portfolio));x.success(2,market(x.page.symbols))
 const key=x.page.groupMemoryKey+'_portfolio_v1',old=x.store[key]
 x.page.onHide();x.page.onShow();x.success(3,envelope({stock:'two'}));assert.equal(x.requests[4].url,account.POSITIONS_URL)
 x.failure(4);assert.equal(x.store[key],old);assert.equal(x.page.portfolioStamp,'one')
 x.page.onHide();x.page.onShow();x.success(5,envelope({stock:'two'}));assert.equal(x.requests[6].url,account.POSITIONS_URL)
 x.success(6,envelope({curGroup:null,groups:[]}));assert.equal(JSON.parse(x.store[key]).stock,'two');assert.equal(x.page.symbols.length,0)
})
test('bad cache and failed last fall back to full request; auth expiry never does',()=>{
 const x=mount('index',{session_token:'cache-user'},{manualLast:true});x.page.onShow();x.success(0,envelope({stock:'one'}));x.success(1,envelope(portfolio))
 const key=x.page.groupMemoryKey+'_portfolio_v1'
 const y=mount('index',{...x.store,[key]:'{bad'},{manualLast:true});y.page.onShow();assert.equal(y.page.portfolio,null)
 y.failure(0);assert.equal(y.requests[1].url,account.POSITIONS_URL)
 const z=mount('index',x.store,{manualLast:true});z.page.onShow();z.success(0,{code:401,data:{}})
 assert.equal(z.requests.length,1);assert.equal(z.page.loggedIn,false);assert.equal(z.page.portfolio,null);assert.equal(z.store.session_token,undefined)
})
test('empty cache is a hit; accounts and hidden late last responses stay isolated',()=>{
 const x=mount('index',{session_token:'cache-user'},{manualLast:true});x.page.onShow();x.success(0,envelope({stock:'empty'}));x.success(1,envelope({curGroup:null,groups:[]}))
 const y=mount('index',x.store,{manualLast:true});y.page.onShow();y.success(0,envelope({stock:'empty'}));assert.equal(y.requests.length,1);assert.equal(y.page.loadedOnce,true)
 const z=mount('index',{...x.store,session_token:'another'},{manualLast:true});z.page.onShow();assert.equal(z.page.portfolio,null)
 z.page.onHide();z.success(0,envelope({stock:'empty'}));assert.equal(z.requests.length,1)
})
test('cache write failure allows current-page reuse but new page must reload',()=>{
 const x=mount('index',{session_token:'cache-user'},{manualLast:true,setFail:true});x.page.onShow();x.success(0,envelope({stock:'one'}));x.success(1,envelope(portfolio));x.success(2,market(x.page.symbols))
 assert.equal(x.store[x.page.groupMemoryKey+'_portfolio_v1'],undefined)
 x.page.onHide();x.page.onShow();x.success(3,envelope({stock:'one'}));assert.match(x.requests[4].url,/eastmoney/)
 const y=mount('index',x.store,{manualLast:true});y.page.onShow();y.success(0,envelope({stock:'one'}));assert.equal(y.requests[1].url,account.POSITIONS_URL)
})
