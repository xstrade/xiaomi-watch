'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const vm=require('node:vm')
const networkFile=fs.readFileSync('src/services/network.js','utf8')
  .replace(/export (const|function) /g,'$1 ')
const utilCtx={globalThis:{}}
vm.runInNewContext(networkFile+
  '\n globalThis.exports={BACKEND_PROBE_URL,MARKET_PROBE_URL,networkTypeLabel,safeRequestCode,describeProbe}',utilCtx)
const util=utilCtx.globalThis.exports

function pageSimulator(opts={}){
 const src=fs.readFileSync('src/pages/settings/settings.ux','utf8')
   .split('<script>')[1].split('</script>')[0]
   .replace(/^\s*import .*$/gm,'')
   .replace('export default','module.exports =')
 const requests=[]
 let reads=0
 const env={
  module:{exports:{}},
  router:{back(){},push(){}},
  storage:{get({success}){success(opts.token||'')}},
  readStoredValue:v=>v,
  network:{
   getType({success,fail}){
     reads++
     if(opts.networkThrows) throw Error('API permission')
     if(opts.networkDeferred){env.network.saved={success,fail};return}
     if(opts.networkFails){fail?.('denied',201);return}
     success({type:opts.type||'wifi'})
   }
  },
  fetch:{fetch(args){
    requests.push(args)
    if(opts.fetchThrows)throw Error('no-route')
  }},
  setTimeout,clearTimeout,
  BACKEND_PROBE_URL:util.BACKEND_PROBE_URL,
  MARKET_PROBE_URL:util.MARKET_PROBE_URL,
  networkTypeLabel:util.networkTypeLabel,
  describeProbe:util.describeProbe
 }
 vm.runInNewContext(src,env)
 const def=env.module.exports
 const page=Object.assign({},def.private,def)
 page.onShow()
 const respond=(index,code)=>{
   const req=requests[index]
   assert.ok(req,'no request at '+index)
   req.success({code})
 }
 const fail=(index,code)=>{
   const req=requests[index]
   assert.ok(req,'no request at '+index)
   req.fail({},code)
 }
 return {page,env,requests,respond,fail,get reads(){return reads}}
}

test('network label includes S5 Bluetooth, Wi-Fi and offline state',()=>{
 assert.equal(util.networkTypeLabel('bluetooth'),'蓝牙')
 assert.equal(util.networkTypeLabel('wifi'),'Wi-Fi')
 assert.equal(util.networkTypeLabel('none'),'未联网')
 assert.equal(util.networkTypeLabel('5g'),'移动网络')
 assert.equal(util.networkTypeLabel('other'),'未知')
})
test('URLs use only fixed production backend and EastMoney; never include tokens',()=>{
 assert.equal(util.BACKEND_PROBE_URL,
   'https://api.hqzs.top/apis/position/stock/hot_list?size=1')
 assert.match(util.MARKET_PROBE_URL,/^https:\/\/push2\.eastmoney\.com\//)
 assert.doesNotMatch(util.BACKEND_PROBE_URL+util.MARKET_PROBE_URL,
   /token|account|password|login|restore/i)
})
test('HTTP 200 and 401 prove transport reachability; 503 and fetch errors do not',()=>{
 assert.equal(util.describeProbe({code:200}),'可达')
 assert.equal(util.describeProbe({code:401}),'可达')
 assert.equal(util.describeProbe({code:503}),'HTTP503')
 assert.equal(util.describeProbe(null,202),'失败(202)')
 assert.equal(util.describeProbe(null,undefined),'失败(?)')
 assert.equal(util.safeRequestCode(-1),'?')
})
test('BLE diagnostics reports independent backend/market failures without auth',()=>{
 const x=pageSimulator({type:'bluetooth',token:'secret-do-not-send'})
 x.page.diagnoseNetwork()
 assert.equal(x.reads,1)
 assert.equal(x.requests.length,1)
 assert.equal(x.requests[0].method,'GET')
 assert.equal(x.requests[0].header,undefined)
 x.fail(0,202)
 assert.equal(x.requests.length,2)
 assert.equal(x.requests[1].header,undefined)
 x.fail(1,203)
 assert.equal(x.page.diagnosing,false)
 assert.equal(x.page.networkSummary,'蓝牙网络无法访问 HTTPS')
 assert.equal(x.page.message,'后端失败(202) · 行情失败(203)')
 assert.equal(x.requests.some(req=>JSON.stringify(req).includes('secret-do-not-send')),false)
})
test('Wi-Fi diagnostics completes when both real HTTP endpoints are reachable',()=>{
 const x=pageSimulator({type:'wifi'})
 x.page.diagnoseNetwork()
 x.respond(0,200)
 x.respond(1,200)
 assert.equal(x.page.networkSummary,'Wi-Fi · 两条网络链路正常')
 assert.equal(x.page.message,'后端可达 · 行情可达')
 assert.equal(x.page.diagnosing,false)
})
test('partial backend reachability is not misreported as no Bluetooth internet',()=>{
 const x=pageSimulator({type:'bluetooth'})
 x.page.diagnoseNetwork()
 x.respond(0,401)
 x.fail(1,202)
 assert.equal(x.page.networkSummary,'蓝牙 · 已检测')
 assert.equal(x.page.message,'后端可达 · 行情失败(202)')
})
test('network status failure still attempts safe HTTPS probes',()=>{
 const x=pageSimulator({networkFails:true})
 x.page.diagnoseNetwork()
 x.respond(0,200)
 x.fail(1,404)
 assert.equal(x.page.networkSummary,'未知 · 已检测')
 assert.equal(x.page.diagnosing,false)
})
test('native getType synchronous throw falls back to network probes',()=>{
 const x=pageSimulator({networkThrows:true})
 x.page.diagnoseNetwork()
 assert.equal(x.requests.length,1)
 x.fail(0,202)
 x.respond(1,200)
 assert.equal(x.page.diagnosing,false)
})
test('rapid taps do not duplicate probe requests',()=>{
 const x=pageSimulator({type:'bluetooth'})
 x.page.diagnoseNetwork()
 x.page.diagnoseNetwork()
 assert.equal(x.reads,1)
 assert.equal(x.requests.length,1)
 x.respond(0,200)
 x.respond(1,200)
 assert.equal(x.page.diagnosing,false)
})
test('page hide invalidates all in-flight callbacks',()=>{
 const x=pageSimulator({type:'bluetooth'})
 x.page.diagnoseNetwork()
 x.page.onHide()
 x.respond(0,200)
 assert.equal(x.requests.length,1,'stale response should not trigger further network calls')
 assert.equal(x.page.diagnosing,false)
})
test('late response after a completed probe does not overwrite diagnosis',()=>{
 const x=pageSimulator({type:'bluetooth'})
 x.page.diagnoseNetwork()
 x.fail(0,202)
 x.fail(1,203)
 const result=x.page.message
 x.respond(0,200)
 x.respond(1,200)
 assert.equal(x.page.message,result)
})
