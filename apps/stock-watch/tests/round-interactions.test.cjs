'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const vm=require('node:vm')
const root=path.resolve(__dirname,'../src')
const text=fs.readFileSync(path.join(root,'pages/index/index.ux'),'utf8')
const source=text.split('<script>')[1].split('</script>')[0].replace(/^\s*import .*$/gm,'').replace('export default','module.exports =')
function svc(name,names){const env={createMarketFetch: native => native,};vm.runInNewContext(fs.readFileSync(path.join(root,'services',name+'.js'),'utf8').replace(/export (const|function) /g,'$1 ')+';globalThis.result={'+names+'}',env);return env.result}
const account=svc('account','POSITIONS_URL,POSITIONS_LAST_URL,sanitizePortfolio,parsePortfolioCache,parseResponse,parsePositions')
const quotes=svc('quotes','buildQuoteUrl,normalizeQuotes,splitQuotes')
const session=svc('session','readStoredValue')
function mount(store={session_token:'test-session'},options={}){
 const requests=[],writes=[],reads=[],routes=[]
 const env={createMarketFetch: native=>native,fetch:{},module:{exports:{}},...account,...quotes,...session,
  router:{push(x){routes.push(x.uri)}},
  storage:{get(o){if(options.deferRead&&!o.key.endsWith('_portfolio_v1')&&o.key.startsWith('stock_watch_group_')){reads.push(o);return}if(options.failRead&&o.key.startsWith('stock_watch_group_')){o.fail();return}o.success(store[o.key]||'')},
   set(o){if(options.deferWrite&&!o.key.endsWith('_portfolio_v1')){writes.push(o);return}if(options.failWrite){o.fail();return}store[o.key]=o.value;if(o.success)o.success()},
   delete(o){delete store[o.key];if(o.success)o.success()}},
  fetch:{fetch(o){if(o.url===account.POSITIONS_LAST_URL&&!options.manualLast){o.success(reply({stock:'test-stamp'}));return}requests.push(o)}}
 }
 vm.runInNewContext(source+';module.exports.helpers={roundCells,preferenceKey,rememberGroup,groupIdentity}',env)
 const def=env.module.exports,page=Object.assign({},def.private,def)
 return {page,requests,store,writes,reads,routes,helpers:def.helpers,
  success(i,data){requests[i].success(data)},
  write(i){const w=writes[i];store[w.key]=w.value;w.success()}}
}
const position=(id,n=2)=>({group_id:id,group_type:1,group_name:'Group '+id,position:Array.from({length:n},(_,i)=>({info_type:1,info_market:1,info_code:String(900000+id*100+i),info_name:'Example '+i,info_sort:i}))})
const portfolio={curGroup:1,groups:[position(1,16),position(2,3),position(3,0)]}
const reply=data=>({code:200,data:{status:'000',data}})
function ready(options={},store){const x=mount(store,options);x.page.onShow();x.success(0,reply(portfolio));return x}
function quote(x,i=1){const symbols=x.page.symbols;x.success(i,{code:200,data:{data:{diff:symbols.map(s=>({f13:s.market,f12:s.code,f14:s.name,f2:10,f3:1,f4:0.1,f18:9.9}))}}})}
function swipe(page,dx,dy=0){page.onTouchStart({touches:[{identifier:1,clientX:240,clientY:240}]});page.onTouchMove({touches:[{identifier:1,clientX:240+dx,clientY:240+dy}]});page.onTouchEnd({changedTouches:[{identifier:1,clientX:240+dx,clientY:240+dy}]})}

test('one stock is centred on both axes; 14 distribute 3/4/4/3',()=>{
 const {helpers}=mount();let cells=helpers.roundCells([{id:1}],0);assert.equal(cells[0].left+cells[0].width/2,240);assert.equal(cells[0].top+cells[0].height/2,240)
 cells=helpers.roundCells(Array.from({length:14},(_,i)=>({id:i})),0)
 assert.deepEqual([0,1,2,3].map(c=>cells.filter(x=>x.column===c).length),[3,4,4,3]);assert.deepEqual(Array.from(cells.slice(0,8),x=>x.column),[1,2,1,2,1,2,1,2])
})
test('counts 1-200: no overlap or circle/header clipping, all page items preserved',()=>{
 const {helpers}=mount()
 for(let n=1;n<=200;n++){
  const stocks=Array.from({length:n},(_,i)=>({id:i})),ids=[]
  for(let p=0;p<Math.ceil(n/14);p++){
   const cells=helpers.roundCells(stocks,p);ids.push(...Array.from(cells,c=>c.id))
   for(let i=0;i<cells.length;i++){
    const c=cells[i];assert.ok(c.top>=96)
    for(const x of [c.left,c.left+c.width])for(const y of [c.top,c.top+c.height])assert.ok(Math.hypot(x-240,y-240)<=234+1e-6)
    for(const d of cells.slice(i+1))assert.ok(c.left+c.width<=d.left||d.left+d.width<=c.left||c.top+c.height<=d.top||d.top+d.height<=c.top)
   }
  }
  assert.deepEqual(ids,stocks.map(s=>s.id))
 }
})
test('left/right switch once; vertical pages current group without network calls',()=>{
 const x=ready();quote(x);const before=x.requests.length
 swipe(x.page,0,-100);assert.equal(x.page.stockPage,1);assert.equal(x.page.groupId,1);assert.equal(x.requests.length,before)
 swipe(x.page,0,-100);assert.equal(x.page.stockPage,1)
 swipe(x.page,0,100);assert.equal(x.page.stockPage,0)
 swipe(x.page,-100);assert.equal(x.page.groupId,2);assert.equal(x.requests.length,before+1)
 swipe(x.page,100);assert.equal(x.page.groupId,1);assert.equal(x.requests.length,before+2)
})
test('tap, diagonal swipe, multitouch and unmatched touch identifiers do not switch',()=>{
 const x=ready();for(const xy of [[10,0],[60,55],[20,100]])swipe(x.page,...xy);assert.equal(x.page.groupId,1)
 x.page.onTouchStart({touches:[{clientX:200,clientY:200},{clientX:210,clientY:200}]});x.page.onTouchEnd({changedTouches:[{clientX:50,clientY:200}]});assert.equal(x.page.groupId,1)
 x.page.onTouchStart({touches:[{identifier:3,clientX:200,clientY:200}]});x.page.onTouchEnd({changedTouches:[{identifier:4,clientX:20,clientY:200}]});assert.equal(x.page.groupId,1)
})
test('an initially vertical gesture stays vertical even if released sideways',()=>{
 const x=ready();x.page.onTouchStart({touches:[{clientX:200,clientY:200}]});x.page.onTouchMove({touches:[{clientX:202,clientY:260}]});x.page.onTouchEnd({changedTouches:[{clientX:60,clientY:215}]});assert.equal(x.page.groupId,1)
})
test('empty groups remain selectable; one group never dispatches duplicate quotes',()=>{
 const x=ready();x.page.previousGroup();assert.equal(x.page.groupId,3);assert.equal(x.page.stocks.length,0);swipe(x.page,-100);assert.equal(x.page.groupId,1)
 x.page.groups=[{id:1}];const n=x.requests.length;swipe(x.page,-100);assert.equal(x.requests.length,n)
})
test('group is saved before quote completion and restored before first group render',()=>{
 const x=ready();swipe(x.page,-100);const key=x.page.groupMemoryKey;assert.equal(x.store[key],'2');x.page.onHide()
 const y=mount(x.store);y.page.onShow();assert.equal(String(y.page.groupId),'2');assert.equal(y.requests.length,1)
 assert.equal(y.page.groupName,'Group 2');assert.equal(y.page.symbols.length,3);assert.equal(y.requests.length,1)
 assert.ok(y.requests[0].url.includes('900200'));assert.ok(!y.requests[0].url.includes('900100'))
})
test('slow preference reads do not fetch the default group first or revive a hidden page',()=>{
 const x=mount(undefined,{deferRead:true});x.page.onShow();assert.equal(x.page.sessionReady,false);assert.equal(x.requests.length,0)
 x.page.onHide();x.reads[0].success('2');assert.equal(x.requests.length,0)
 x.page.onShow();x.reads[1].success('2');assert.equal(x.requests.length,1);x.success(0,reply(portfolio));assert.equal(x.page.groupId,2)
})
test('renamed remembered groups survive; deleted groups fall back; empty remembered groups stay empty',()=>{
 for(const id of ['2','3','99']){
  const x=mount();x.store[x.helpers.preferenceKey(x.store.session_token)]=id;x.page.onShow()
  const p=JSON.parse(JSON.stringify(portfolio));p.groups[1].group_name='Renamed';x.success(0,reply(p))
  assert.equal(x.page.groupId,id==='99'?1:Number(id));if(id==='2')assert.equal(x.page.groupName,'Renamed');if(id==='3')assert.equal(x.requests.length,1)
 }
})
test('serial preference writes preserve the final choice during rapid swipes and page close',()=>{
 const x=ready({deferWrite:true});x.page.nextGroup();x.page.nextGroup();assert.equal(x.writes.length,1)
 x.page.onHide();x.write(0);assert.equal(x.writes.length,2);assert.equal(x.writes[1].value,'3');x.write(1)
 assert.equal(x.store[x.page.groupMemoryKey],'3')
})
test('storage failures do not block groups or cause infinite retries',()=>{
 const x=ready({failRead:true,failWrite:true});x.page.nextGroup();assert.equal(x.page.groupId,2);assert.equal(x.requests.length,3)
})
test('preference keys separate accounts, preserve recognised account IDs on token rotation, and never include token',()=>{
 const {helpers}=mount();const jwt=obj=>'e30.'+Buffer.from(JSON.stringify(obj)).toString('base64url')+'.signature'
 const a=jwt({account_id:11,exp:1}),b=jwt({account_id:11,exp:2}),c=jwt({account_id:12,exp:2})
 assert.equal(helpers.preferenceKey(a),helpers.preferenceKey(b));assert.notEqual(helpers.preferenceKey(a),helpers.preferenceKey(c));assert.ok(!helpers.preferenceKey(a).includes(a))
 for(const bad of ['opaque-a','a.***.b','a.bnVsbA.b'])assert.doesNotThrow(()=>helpers.preferenceKey(bad))
})
test('other accounts do not restore a previous account group',()=>{
 const x=ready();x.page.nextGroup();const y=mount({...x.store,session_token:'different-account'});y.page.onShow();y.success(0,reply(portfolio));assert.equal(y.page.groupId,1)
})
test('real page re-entry automatically refreshes but duplicate onShow does not double request',()=>{
 const x=ready();quote(x);let count=x.requests.length;x.page.onShow();assert.equal(x.requests.length,count)
 x.page.onHide();x.page.onShow();assert.equal(x.requests.length,count+1);assert.match(x.requests[count].url,/eastmoney/)
})
test('late previous-group quote cannot overwrite the selected group',()=>{
 const x=ready();x.page.nextGroup();quote(x,2);const ids=x.page.stocks.map(s=>s.id);x.success(1,{code:200,data:{data:{diff:[]}}});assert.equal(x.page.groupId,2);assert.deepEqual(x.page.stocks.map(s=>s.id),ids)
})
test('touch drag cannot accidentally open settings and is cleared when the page hides',()=>{
 const x=ready();swipe(x.page,-100);x.page.openSettings();assert.equal(x.routes.length,0)
 x.page.onTouchStart({touches:[{clientX:240,clientY:240}]});x.page.onHide();assert.equal(x.page.gesture,null)
})


test('stock tap opens daily history, swipe suppression and hidden pages block navigation',()=>{
 const x=ready();quote(x)
 x.page.openStock(x.page.stocks[0].id)
 assert.equal(x.routes[0],'/pages/detail')
 x.page.openStock('not-a-current-symbol');assert.equal(x.routes.length,1)
 swipe(x.page,-100);x.page.openStock(x.page.stocks[0].id);assert.equal(x.routes.length,1)
 x.page.suppressClickUntil=0;x.page.onHide();x.page.openStock(x.page.stocks[0].id);assert.equal(x.routes.length,1)
 assert.match(text,/onclick="openStock\(\$item.id\)"/)
})

test('identical confirmed group preference skips storage writes; failed writes remain retryable',()=>{
 const x=mount(undefined,{deferWrite:true});const save=x.helpers.rememberGroup
 save('perf-key',1);assert.equal(x.writes.length,1);x.write(0)
 save('perf-key',1);assert.equal(x.writes.length,1)
 save('perf-key',2);assert.equal(x.writes.length,2);x.writes[1].fail()
 save('perf-key',2);assert.equal(x.writes.length,3)
})
