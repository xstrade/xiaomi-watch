import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {createRequire} from 'node:module'
import {assertDetailChart,assertIntradayChart,analyzeIntradayChart} from '../chart-check.cjs'

const require=createRequire(import.meta.url)
const {prepareNavigation}=require('../prepare-navigation-probe.cjs')
const {fixtureKlines,fixtureIntraday,prepareDetail}=require('../prepare-detail-probe.cjs')
const loadService=require('../../../apps/stock-watch/scripts/load-service.cjs')

function readStoredValue (value) {
  if (typeof value === 'string') return value
  if (!value || typeof value !== 'object') return ''
  if (typeof value.data === 'string') return value.data
  if (typeof value.value === 'string') return value.value
  return ''
}

function loadMarketFetch (root) { return loadService('chart-fetch',{},root) }

function loadPage (ux, deps, timers=[]) {
  const match=ux.match(/<script>([\s\S]*?)<\/script>/)
  assert.ok(match,'page script exists')
  const source=match[1]
    .replace(/^import\s+.*$/gm,'')
    .replace('export default {','return {')
  const names=['router','fetch','storage','readStoredValue','createMarketFetch','historyWindow','buildHistoryUrl','parseHistory','historyChart','sessionChart','buildIntradayUrl','parseIntraday','console','setTimeout','clearTimeout','Date']
  const values=[deps.router,deps.fetch,deps.storage,readStoredValue,deps.createMarketFetch,deps.history.historyWindow,
    deps.history.buildHistoryUrl,deps.history.parseHistory,deps.history.historyChart,
    deps.history.sessionChart,deps.intraday.buildIntradayUrl,deps.intraday.parseIntraday,
    deps.console || {info(){},error(){}},(fn,delay)=>{timers.push({fn,delay});return timers.length},()=>{},Date]
  const page=Function(...names,source)(...values)
  // Parsing and preference behavior are the target here; native rendering is
  // independently validated by the emulator screenshot check.
  page.renderChart=function () {}
  return page
}

function loadHomePage (ux, deps, timers=[]) {
  const match=ux.match(/<script>([\s\S]*?)<\/script>/)
  assert.ok(match,'home page script exists')
  const source=match[1]
    .replace(/^import\s+.*$/gm,'')
    .replace('export default {','return {')
  const names=['router','storage','fetch','createMarketFetch','readStoredValue','console','setTimeout']
  const values=[deps.router,deps.storage,deps.fetch,deps.createMarketFetch,readStoredValue,
    {info(){},error(){}},(fn,delay)=>{timers.push({fn,delay});return timers.length}]
  return Function(...names,source)(...values)
}

function instance (definition) {
  const page=Object.assign({},definition.private,definition)
  delete page.private
  return page
}

function makeStorage (initial={}) {
  const values={...initial}
  return {values,
    get(options){options.success(values[options.key])},
    set(options){values[options.key]=options.value;if(options.success)options.success()},
    delete(options){delete values[options.key];if(options.success)options.success()}}
}

function image (width=466,height=466) {
  const data=Buffer.alloc(width*height*4)
  for(let i=0;i<data.length;i+=4){data[i]=14;data[i+1]=17;data[i+2]=22;data[i+3]=255}
  return {data,width,height}
}

function putPixel (img,x,y,r=232,g=92,b=103) {
  x=Math.round(x);y=Math.round(y)
  if(x<0||y<0||x>=img.width||y>=img.height)return
  const p=(y*img.width+x)*4
  img.data[p]=r;img.data[p+1]=g;img.data[p+2]=b;img.data[p+3]=255
}

function drawPolyline (img,points,radius=1) {
  const scale=img.width/480
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i]
    const steps=Math.ceil(Math.max(Math.abs(b[0]-a[0]),Math.abs(b[1]-a[1]))*scale*1.5)
    for(let n=0;n<=steps;n++){
      const f=steps?n/steps:0
      const x=(a[0]+(b[0]-a[0])*f)*scale
      const y=(a[1]+(b[1]-a[1])*f)*scale
      for(let dy=-radius;dy<=radius;dy++)for(let dx=-radius;dx<=radius;dx++)putPixel(img,x+dx,y+dy)
    }
  }
}

function drawDot (img,x,y,radius=4) {
  const scale=img.width/480
  x*=scale;y*=scale;radius*=scale
  for(let dy=-Math.ceil(radius);dy<=Math.ceil(radius);dy++)for(let dx=-Math.ceil(radius);dx<=Math.ceil(radius);dx++){
    if(dx*dx+dy*dy<=radius*radius)putPixel(img,x+dx,y+dy)
  }
}

test('detail native fixture exercises stored mode, history, swipe, intraday blank tail and reentry',async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'vela-detail-fixture-'))
  const timers=[]
  try{
    const source=new URL('../../../apps/stock-watch/src',import.meta.url)
    fs.cpSync(source,root,{recursive:true})
    prepareNavigation(root)
    const now=Date.UTC(2026,9,14,12)
    const result=prepareDetail(root,now)
    assert.ok(result.rows>=80)
    assert.equal(result.intradayRows,6)
    const detailPath=path.join(root,'pages/detail/detail.ux')
    const home=fs.readFileSync(path.join(root,'pages/index/index.ux'),'utf8')
    const detail=fs.readFileSync(detailPath,'utf8')
    const manifest=JSON.parse(fs.readFileSync(path.join(root,'manifest.json'),'utf8'))
    assert.ok(manifest.router.pages['pages/detail'])
    assert.match(detail,/ciNativeFetch\.fetch\(options\)/)
    assert.match(detail,/createMarketFetch\(\{ fetch: function/)
    assert.match(detail,/CI_NATIVE_DETAIL_HISTORY_FETCH_OK/)
    assert.match(detail,/CI_NATIVE_DETAIL_INTRADAY_FETCH_OK/)
    assert.match(detail,/CI_NATIVE_MARKET_FALLBACK_OK/)
    assert.match(detail,/CI_NATIVE_DETAIL_PROGRAMMATIC_SWIPE_DISPATCHED/)
    assert.match(detail,/CI_NATIVE_DETAIL_MODE_STORAGE_READBACK_OK/)
    assert.match(detail,/CI_NATIVE_DETAIL_REENTRY_INTRADAY_RESTORED/)
    const generatedRows=detail.match(/const ciHistoryRows = ([\s\S]*?)\nconst ciIntradayRows/)
    assert.ok(generatedRows,'history rows are generated in the disposable page')
    const generatedExpression=generatedRows[1]
    assert.ok(Buffer.byteLength(generatedExpression)<1500,
      'probe source must not embed the serialized daily history payload')
    assert.deepEqual(Function('return '+generatedExpression)(),fixtureKlines(now),
      'runtime generation preserves every fixture date, value, and point in order')
    assert.doesNotMatch(detail,/CI_NATIVE_DETAIL_REENTRY_PUSH/)
    assert.match(home,/CI_NATIVE_DETAIL_INITIAL_HISTORY_SAVED/)
    assert.match(home,/ciResumeDetail \(\)/)
    assert.match(home,/CI_NATIVE_DETAIL_REENTRY_HOME_VISIBLE/)
    assert.match(home,/CI_NATIVE_DETAIL_REENTRY_PUSH/)
    assert.match(home,/uri:'\/pages\/detail'/)

    const history=loadService('history',{},root)
    const intraday=loadService('intraday',{},root)
    const createMarketFetch=loadMarketFetch(root).createMarketFetch
    const rows=fixtureKlines(now)
    const storage=makeStorage({stock_watch_chart_type_v1:'history'})
    const logs=[]
    let backCount=0
    const routes=[]
    const router={back(){backCount++},push(route){routes.push(route)}}
    const fetch={fetch(){throw new Error('Probe must route through the injected market adapter')}}
    const probeConsole={info(...values){logs.push(values.join(' '))},error(...values){logs.push(values.join(' ') )}}
    const definition=loadPage(detail,{router,fetch,storage,history,intraday,createMarketFetch,console:probeConsole},timers)
    const page=instance(definition)
    page.market='1';page.code='900001';page.name='测试股票'
    page.onShow()
    assert.equal(page.mode,'history')
    assert.equal(page.ready,true,JSON.stringify({mode:page.mode,loading:page.loading,statusTitle:page.statusTitle,statusNote:page.statusNote,logs}))
    assert.ok(page.pointCount>=80)
    assert.equal(page.lastDate,rows.at(-1).slice(0,10).slice(5).replace('-','/'))
    assert.ok(page.chartDatasets[0].data.length>=80)

    page.onTouchStart({detail:{touches:[{clientX:240,clientY:260,identifier:1}]}})
    page.onTouchEnd({detail:{changedTouches:[{clientX:315,clientY:261,identifier:1}]}})
    assert.equal(page.mode,'intraday')
    assert.ok(logs.includes('CI_NATIVE_MARKET_FALLBACK_OK'))
    assert.equal(logs.filter(value=>value==='CI_NATIVE_MARKET_FALLBACK_OK').length,1)
    assert.equal(storage.values.stock_watch_chart_type_v1,'intraday')
    assert.equal(page.firstDate,'09:30')
    assert.equal(page.lastDate,'15:00')
    assert.equal(page.ready,true,JSON.stringify({statusTitle:page.statusTitle,statusNote:page.statusNote,logs}))
    const endX=(page.chartViews[0].offset+page.chartViews[0].width)/350
    assert.equal(page.chartDatasets[0].data.length,76)
    assert.ok(endX>0.30&&endX<0.33,`10:45 should occupy about 31% of the 09:30–15:00 axis; got ${endX}`)

    const reentryTimer=timers.filter(timer=>timer.delay===15000).at(-1)
    assert.ok(reentryTimer,'native probe schedules storage readback after the first intraday render')
    reentryTimer.fn()
    assert.equal(storage.values.ci_detail_reentry,'1')
    assert.equal(backCount,1,'detail returns to Home after persisting the reentry flag')

    const homeTimers=[]
    const homeDefinition=loadHomePage(home,{router,storage,fetch,createMarketFetch},homeTimers)
    const homePage=instance(homeDefinition)
    homePage.ciResumeDetail()
    assert.equal(homePage.ciReentryActive,true)
    const homeReentryTimer=homeTimers.find(timer=>timer.delay===2500)
    assert.ok(homeReentryTimer,'Home owns the delayed reentry route push')
    homeReentryTimer.fn()
    assert.deepEqual(routes,[{uri:'/pages/detail',params:{market:'1',code:'900001',name:'六个月收盘走势'}}])

    const reentered=instance(loadPage(detail,{router,fetch,storage,history,intraday,createMarketFetch,console:probeConsole},timers))
    reentered.market='1';reentered.code='900001';reentered.name='测试股票'
    reentered.onShow()
    assert.equal(reentered.mode,'intraday')
    assert.equal(reentered.ready,true)
    assert.equal(storage.values.stock_watch_chart_type_v1,'intraday')
    assert.equal(logs.filter(value=>value==='CI_NATIVE_MARKET_FALLBACK_OK').length,2,
      'the fresh detail route also traverses both EastMoney failures and the Tencent fallback')
  }finally{fs.rmSync(root,{recursive:true,force:true})}
})

test('native history screenshot requires a full-width line across the plot',()=>{
  const imageData=image()
  const points=[]
  for(let i=0;i<=100;i++)points.push([67+i*3.4,265+Math.sin(i*0.19)*36])
  drawPolyline(imageData,points,0)
  const clean=assertDetailChart(imageData)
  assert.ok(clean.xBins>=9)

})

test('native history line remains valid when the platform draws point symbols',()=>{
  const points=[]
  for(let i=0;i<=100;i++)points.push([67+i*3.4,265+Math.sin(i*0.19)*36])
  const withSymbols=image()
  drawPolyline(withSymbols,points,0)
  for(let i=0;i<points.length;i+=6)drawDot(withSymbols,points[i][0],points[i][1],4)
  assert.doesNotThrow(()=>assertDetailChart(withSymbols))
})

test('native intraday screenshot ends near 10:45 and has no colored future tail',()=>{
  const clean=image()
  drawPolyline(clean,[[67,277],[105,257],[145,266],[175,238]],1)
  const result=assertIntradayChart(clean)
  assert.ok(result.rightRatio>0.30&&result.rightRatio<0.33)
  assert.equal(result.futureBlank,true)

  const future=image()
  drawPolyline(future,[[67,277],[105,257],[145,266],[175,238]],1)
  drawPolyline(future,[[210,238],[290,260],[400,242]],1)
  assert.equal(analyzeIntradayChart(future).intradayVisible,false)

  const marker=image()
  drawPolyline(marker,[[67,277],[105,257],[145,266],[175,238]],1)
  drawDot(marker,175,238,4)
  assert.equal(analyzeIntradayChart(marker).intradayVisible,true)
})

test('production detail page contains no native probe fixture hooks',()=>{
  const production=new URL('../../../apps/stock-watch/src/pages/detail/detail.ux',import.meta.url)
  const source=fs.readFileSync(production,'utf8')
  assert.doesNotMatch(source,/ciHistoryRows|CI_NATIVE_DETAIL|ciHistoryFetch|ciSwipeScheduled/)
})
