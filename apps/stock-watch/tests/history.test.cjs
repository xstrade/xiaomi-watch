const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const vm=require('node:vm')
const source=fs.readFileSync('src/services/history.js','utf8').replace(/export /g,'')+'\nglobalThis.api={historyWindow,buildHistoryUrl,parseHistory,historyChart,sessionChart}'
const ctx={globalThis:{}}
vm.runInNewContext(source,ctx)
const api=ctx.globalThis.api
const range={start:'2026-04-14',end:'2026-10-13'}
const rows=(klines)=>({rc:0,data:{klines}})
test('daily history uses unadjusted closes and bounded six calendar months',()=>{
 const url=new URL(api.buildHistoryUrl(1,'600000',range))
 assert.equal(url.hostname,'push2his.eastmoney.com')
 for(const [k,v] of Object.entries({klt:'101',fqt:'0',lmt:'250',beg:'20260414',end:'20261013',secid:'1.600000'})) assert.equal(url.searchParams.get(k),v)
 assert.throws(()=>api.buildHistoryUrl(1,'600000&token=x',range))
 assert.throws(()=>api.buildHistoryUrl(999,'600000',range))
 assert.throws(()=>api.buildHistoryUrl(1,'600000',{start:'2026-02-30',end:'2026-10-13'}))
})
test('calendar bounds clamp month ends and exclude current market date',()=>{
 const cn=api.historyWindow(1,Date.parse('2026-08-31T15:00:00Z'))
 assert.equal(cn.start,'2026-02-28'); assert.equal(cn.end,'2026-08-30')
 assert.equal(api.historyWindow(105,Date.parse('2026-10-14T01:00:00Z')).end,'2026-10-12')
 assert.equal(api.historyWindow(0,Date.parse('2024-08-31T01:00:00Z')).start,'2024-02-29')
})
test('CSV close only, sorted unique dates, bounds and invalid price filtering',()=>{
 const actual=api.parseHistory(rows(['2026-10-13,999,12.34','2026-04-14,500,10','2026-04-14,500,11','2026-10-14,999,20','2026-02-30,999,11','2026-05-01,999,-1','2026-05-02,999,NaN','2026-05-03,999,','2026-04-13,999,5']),range)
 assert.deepEqual(JSON.parse(JSON.stringify(actual)),[{date:'2026-04-14',close:11},{date:'2026-10-13',close:12.34}])
 assert.equal(api.parseHistory({data:null},range).length,0)
 assert.throws(()=>api.parseHistory({rc:1,data:{klines:[]}},range))
 assert.throws(()=>api.parseHistory({data:{}},range))
})
test('chart retains precise prices with padded integer coordinates and flat history',()=>{
 const chart=api.historyChart([{date:'2026-04-14',close:1.123},{date:'2026-10-13',close:1.231}])
 assert.equal(chart.latest,'1.231'); assert.equal(chart.change,'+9.62%')
 assert.deepEqual(Array.from(chart.datasets[0].data),[100,900]); assert.equal(chart.datasets[0].gradient,false)
 const flat=api.historyChart([{date:'2026-10-12',close:12},{date:'2026-10-13',close:12}])
 assert.deepEqual(Array.from(flat.datasets[0].data),[500,500]); assert.equal(flat.change,'0.00%')
})
const ux=fs.readFileSync('src/pages/detail/detail.ux','utf8')
function mount(throws=false){
 const requests=[]; let backs=0
 const code=ux.match(/<script>([\s\S]*?)<\/script>/)[1].replace(/^import .*$/gm,'').replace('export default','globalThis.component =')
 const context={createMarketFetch: native => native,...api,readStoredValue:x=>x,storage:{get(o){o.success('history')},set(o){if(o.success)o.success()}},setTimeout(){return 1},clearTimeout(){},globalThis:{},router:{back(){backs++}},fetch:{fetch(o){if(throws)throw Error('native');requests.push(o)}}}
 vm.runInNewContext(code,context)
 const def=context.globalThis.component
 return {page:{...def.public,...def.private,...def,market:'1',code:'600000',name:'测试'},requests,backs:()=>backs}
}
function validResponse(){return {code:200,data:JSON.stringify(rows([api.historyWindow(1).end+',999,12.34']))}}
test('detail route uses a native chart and round-safe back control',()=>{
 const manifest=JSON.parse(fs.readFileSync('src/manifest.json','utf8'))
 assert.equal(manifest.router.pages['pages/detail'].component,'detail')
 assert.match(ux,/<chart/);assert.doesNotMatch(ux,/<svg|<polyline|<image|chartPng/)
 assert.match(ux,/日收盘/);assert.match(ux,/top: 416px; left: 180px; width: 120px/)
})
test('detail displays close, deduplicates active request, ignores hidden responses and resumes',()=>{
 const {page,requests}=mount();page.onShow();assert.equal(requests.length,1);assert.equal(page.loading,true)
 page.loadHistory();assert.equal(requests.length,1);page.onHide();requests[0].success(validResponse());assert.equal(page.ready,false)
 page.onShow();assert.equal(requests.length,2);requests[1].success(validResponse());assert.equal(page.ready,true);assert.equal(page.latest,'12.34');assert.equal(page.pointCount,1)
 page.onShow();assert.equal(requests.length,2)
})
test('detail failure/empty retry, HTTP validation, destroyed callback rejection and back',()=>{
 const {page,requests,backs}=mount();page.onShow();requests[0].fail();assert.equal(page.loading,false)
 page.loadHistory();requests[1].success({code:200,data:'{"rc":0,"data":null}'});assert.equal(page.statusTitle,'暂无历史行情')
 page.loadHistory();requests[2].success({code:500,data:'{}'});assert.equal(page.statusTitle,'行情数据异常')
 page.loadHistory();requests[3].success({data:validResponse().data});assert.equal(page.ready,false)
 page.loadHistory();page.onDestroy();requests[4].success(validResponse());assert.equal(page.ready,false)
 page.goBack();assert.equal(backs(),1)
})
test('invalid route blocks network and synchronous native failure releases loading',()=>{
 const {page,requests}=mount();page.code='bad&injected=x';page.onShow();assert.equal(requests.length,0);assert.equal(page.statusTitle,'无法查看走势')
 const native=mount(true).page;native.onShow();assert.equal(native.loading,false);assert.equal(native.statusTitle,'行情源暂不可用')
})
