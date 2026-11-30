#!/usr/bin/env node
// Actual emulator smoke test; never call this "passed" on compilation alone.
// SDK provisioning is experimental on ephemeral GitHub Ubuntu runners.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { changedRatio, darkTopRatio, keyboardSurfaceRatio } from './visual-check.mjs'

const require=createRequire(import.meta.url)
const emulatorSDK = require('@aiot-toolkit/emulator')
const {VvdManager,getDefaultImage} = emulatorSDK
const archTypes = emulatorSDK.IVvdArchType || emulatorSDK.IAvdArchType || {}
const armArch = archTypes.arm || archTypes.ARM || 'arm'
const {PNG}=require('pngjs')
const {analyzeDetailChart,analyzeIntradayChart}=require('./chart-check.cjs')
const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..')
const project=path.resolve(repo,process.env.VELA_PROJECT||'apps/stock-watch')
const dir=path.resolve(repo,process.env.VELA_REPORT_DIR||'reports/vela-linux')
const sdkHome=path.resolve(process.env.VELA_SDK_HOME||path.join(os.homedir(),'.vela','sdk'))
const serial=process.env.VELA_ADB_SERIAL||'emulator-5554'
const manifest=JSON.parse(fs.readFileSync(path.join(project,'src','manifest.json'),'utf8'))
const packageName=manifest.package
const report={startedAt:new Date().toISOString(),project:path.relative(repo,project),package:packageName,image:'vela-miwear-watch-5.0',mode:'ui-smoke',result:'not_run',steps:[],screenshots:[]}
fs.mkdirSync(dir,{recursive:true})
function note(stage,message){
  const value=String(message)
  report.steps.push({stage,message:value,time:new Date().toISOString()})
  console.log('['+stage+'] '+value)
}
function persist(){
  fs.writeFileSync(path.join(dir,'smoke.json'),JSON.stringify(report,null,2)+'\n')
}
async function deadline(label,promise,ms){
  return Promise.race([promise,sleep(ms).then(()=>{throw new Error(label+' timeout after '+ms+'ms')})])
}
async function retry(label,ms,fn){
  const end=Date.now()+ms
  let last
  while(Date.now()<end){
    try{return await fn()}catch(err){last=err;await sleep(2000)}
  }
  throw new Error(label+': '+(last&&last.message||'deadline exceeded'))
}
function adb(args,timeout=18000){
  return execFileSync('adb',['-s',serial,...args],{encoding:'utf8',timeout,stdio:['ignore','pipe','pipe']})
}
async function rawFrame(agent){
  const data=await deadline('getScreenshot',Promise.resolve(agent.getScreenshot()),12000)
  const buf=Buffer.isBuffer(data)?data:(data&&(data.image||data.buffer||data.data))
  if(!Buffer.isBuffer(buf)||buf.length<100)throw new Error('empty screenshot')
  const decoded=PNG.sync.read(buf)
  if(decoded.width<200||decoded.height<200)throw new Error('wrong screenshot geometry')
  return {buf,decoded}
}
async function snap(agent,name){
  const value=await retry('Screenshot '+name,30000,async()=>{
    const data=await deadline('getScreenshot',Promise.resolve(agent.getScreenshot()),12000)
    const buf=Buffer.isBuffer(data)?data:(data&&(data.image||data.buffer||data.data))
    if(!Buffer.isBuffer(buf)||buf.length<100)throw new Error('empty screenshot')
    const decoded=PNG.sync.read(buf)
    if(decoded.width<200||decoded.height<200)throw new Error('wrong screenshot geometry')
    const filename=name+'.png'
    fs.writeFileSync(path.join(dir,filename),buf)
    report.screenshots.push({filename,width:decoded.width,height:decoded.height,bytes:buf.length})
    return decoded
  })
  return value
}
function saveFrame(name,frame){
  const filename=name+'.png'
  fs.writeFileSync(path.join(dir,filename),frame.buf)
  report.screenshots.push({filename,width:frame.decoded.width,height:frame.decoded.height,bytes:frame.buf.length})
  return filename
}
async function press(agent,x,y,holdMs=250){
  await agent.sendMouse({x,y,buttons:1,display:0})
  await sleep(holdMs)
  await agent.sendMouse({x,y,buttons:0,display:0})
}
async function main(){
  if(process.platform!=='linux')throw new Error('Linux required')
  const rpks=fs.readdirSync(path.join(project,'dist')).filter(x=>x.endsWith('.rpk'))
  if(rpks.length!==1)throw new Error('Expected exactly one freshly built RPK')
  const rpk=path.join(project,'dist',rpks[0])
  note('build','Found '+path.basename(rpk))
  const manager=new VvdManager({sdkHome})

  note('sdk','Downloading official Vela emulator SDK (may require public Xiaomi CDN access)')
  const downloader=await manager.downloadSDK({force:false,cliProgress:false,parallelDownloads:3})
  if(!downloader||!downloader.downlodPromise)throw new Error('Vela SDK did not provide a completion promise')
  await deadline('Vela SDK download',downloader.downlodPromise,12*60*1000)
  note('sdk','SDK downloaded')

  const imageType=getDefaultImage()
  if(imageType==null)throw new Error('No Vela 5 image returned by installed SDK')
  const system=manager.getLocalSystemPath(imageType)
  if(!system||!fs.existsSync(system))throw new Error('Vela SDK image unavailable at '+system)
  note('image','Image='+String(imageType)+' at '+system+' arch='+armArch)
  const name='s5-smoke-'+process.pid
  await manager.createVvd({
    name,arch:armArch,imageType,
    imageDir:path.dirname(system),width:'466',height:'466'
  })
  note('create','Created virtual watch '+name)
  const launched=await deadline('Vela 5 emulator boot',Promise.resolve(manager.startVvd({vvdName:name})),150000)
  if(!launched||typeof launched.getAgent!=='function')throw new Error('No gRPC agent returned')
  const agent=await retry('Vela gRPC',90000,async()=>{
    const a=await launched.getAgent()
    if(!a)throw new Error('Agent unavailable')
    return a
  })
  note('boot','gRPC emulator connected')
  await retry('ADB Vela emulator',90000,async()=>{
    if(!adb(['get-state'],5000).includes('device'))throw new Error('Emulator not ready')
  })
  note('adb','Connected '+serial)
  const baseline=await snap(agent,'00-before')

  const runtime=launched.emulatorInstance
  note('sdk-api','Ready to install '+packageName)
  await sleep(6000)
  const remote='/data/app'
  if(runtime && typeof runtime.pushRpk==='function'){
    note('deploy','Using emulator SDK pushRpk')
    await deadline('Vela SDK pushRpk',Promise.resolve(runtime.pushRpk(rpk,packageName)),90000)
  }else{
    note('deploy','Using ADB push fallback')
    adb(['push',rpk,remote+'/'+packageName+'.rpk'],60000)
  }
  note('deploy','App payload uploaded to /data/app/'+packageName+'.rpk')
  // Vela/NuttX does not automatically register an RPK merely because it was
  // copied to /data/app. PackageManager must install it before am start.
  const installOutput=adb(['shell','pm install /data/app/'+packageName+'.rpk'],90000)
  note('install',installOutput.trim().slice(0,900))
  if(/error|failure|failed|not found|unknown command/i.test(installOutput)) {
    throw new Error('Vela package manager rejected the RPK: '+installOutput.slice(0,200))
  }
  // Vela's pm install returns before the asynchronous registration thread
  // finishes. Wait and retry launching, checking each rendered frame.
  let opened
  let lastDark=0
  let launchSuccess=false
  for(let attempt=1;attempt<=4;attempt++){
    await sleep(attempt===1?10000:4000)
    if(runtime && typeof runtime.startApp==='function'){
      try{
        note('start','SDK startApp attempt '+attempt)
        await deadline('SDK startApp',Promise.resolve(runtime.startApp(packageName)),30000)
      }catch(err){
        note('start','Attempt '+attempt+' command error: '+err.message)
      }
    }else{
      const run=spawnSync('adb',['-s',serial,'shell','am start '+packageName],{encoding:'utf8',timeout:12000})
      note('start','Attempt '+attempt+', exit='+run.status)
    }
    await sleep(3000)
    opened=await snap(agent,'01-open-attempt-'+attempt)
    if(opened.width!==baseline.width||opened.height!==baseline.height)throw new Error('Screen geometry changed')
    const visual=changedRatio(baseline.data,opened.data,opened.width,opened.height)
    lastDark=darkTopRatio(opened.data,opened.width,opened.height)
    report.openVisual=visual
    report.darkTopRatio=lastDark
    note('render','Attempt '+attempt+': '+JSON.stringify({...visual,darkTopRatio:lastDark}))
    // Two bright fixture banners (green session + cyan return state) can
    // lower the top-region dark ratio even though the real Vela page rendered.
    // Use both total change and visible pixels for this isolated mode.
    const navigationRendered=process.env.VELA_SCREENSHOT_MODE==='navigation' &&
      visual.changedRatio>=0.12 && visual.visibleRatio>=0.07
    if(navigationRendered || (lastDark>=0.65&&visual.changedRatio>=0.12&&visual.visibleRatio>=0.002)){
      launchSuccess=true
      break
    }
  }
  if(!launchSuccess)throw new Error('Vela app never rendered after four launch attempts; last darkTopRatio='+lastDark)

  if(process.env.VELA_SCREENSHOT_MODE==='navigation'){
    // Exercise real Vela router.push, @system.storage and router.back using
    // lifecycle hooks. Not a claim of real touch event injection.
    await sleep(2600)
    const screenshot=await snap(agent,'02-settings-sync-return')
    let cyan=0
    for(let i=0;i<screenshot.data.length;i+=4){
      const red=screenshot.data[i]
      const green=screenshot.data[i+1]
      const blue=screenshot.data[i+2]
      if(red<60 && green>180 && blue>165)cyan++
    }
    report.navigationProbe={cyanMarkerPixels:cyan,
      screenshot:'02-settings-sync-return.png',result:'not_confirmed'}
    note('navigation','Native Settings → Sync → Home marker pixels: '+cyan)
    if(cyan<700) {
      throw new Error('Vela Settings/Sync routing probe failed: cyan return-home marker absent')
    }
    report.navigationProbe.result='passed'
    if(process.env.VELA_DETAIL_PROBE==='1'){
      note('detail','Waiting for the fixture to open the persisted six-month chart')
      const end=Date.now()+60000
      let historyFrame=null
      let lastAnalysis=null
      while(Date.now()<end){
        await sleep(800)
        const frame=await rawFrame(agent)
        const analysis=analyzeDetailChart(frame.decoded)
        let cyan=0
        for(let i=0;i<frame.decoded.data.length;i+=4){
          const red=frame.decoded.data[i],green=frame.decoded.data[i+1],blue=frame.decoded.data[i+2]
          if(red<60&&green>180&&blue>165)cyan++
        }
        lastAnalysis={...analysis,cyanHomeMarkerPixels:cyan}
        // History must occupy the complete plot. Native symbols may be drawn
        // by the platform chart implementation and are not a probe failure.
        if(cyan<200&&analysis.lineVisible){historyFrame=frame;break}
      }
      if(!historyFrame){
        await snap(agent,'03-detail-chart-timeout')
        throw new Error('Native history chart failed its full-width line check: '+JSON.stringify(lastAnalysis))
      }
      const historyScreenshot=saveFrame('03-detail-chart',historyFrame)
      report.detailChartProbe={...lastAnalysis,screenshot:historyScreenshot,result:'passed',fixturePoints:'synthetic daily closes through production parser and native chart'}
      note('detail','CI_NATIVE_DETAIL_HISTORY_SCREEN_OK: full-width native daily-close line is visible '+JSON.stringify(lastAnalysis))

      note('detail','Waiting for the production horizontal gesture handler to switch to intraday')
      const intradayEnd=Date.now()+45000
      let intradayFrame=null
      let intradayAnalysis=null
      while(Date.now()<intradayEnd){
        await sleep(800)
        const frame=await rawFrame(agent)
        const analysis=analyzeIntradayChart(frame.decoded)
        let cyan=0
        for(let i=0;i<frame.decoded.data.length;i+=4){
          const red=frame.decoded.data[i],green=frame.decoded.data[i+1],blue=frame.decoded.data[i+2]
          if(red<60&&green>180&&blue>165)cyan++
        }
        intradayAnalysis={...analysis,cyanHomeMarkerPixels:cyan}
        if(cyan<200&&analysis.intradayVisible){intradayFrame=frame;break}
      }
      if(!intradayFrame){
        await snap(agent,'04-detail-intraday-timeout')
        throw new Error('Native intraday chart failed the 10:45–15:00 blank-tail check: '+JSON.stringify(intradayAnalysis))
      }
      const intradayScreenshot=saveFrame('04-detail-intraday',intradayFrame)
      report.intradayChartProbe={...intradayAnalysis,screenshot:intradayScreenshot,result:'passed',fixturePoints:'10:45 quote on the native 09:30–15:00 session axis'}
      note('detail','CI_NATIVE_DETAIL_INTRADAY_SCREEN_OK: 10:45 line ends near 31% and future session pixels are blank '+JSON.stringify(intradayAnalysis))

      // The fixture returns Home, then creates a new detail page instance.
      // That instance's disposable fallback is history, so intraday can appear
      // only if the saved native storage preference was read successfully.
      const reentryEnd=Date.now()+45000
      let sawHomeReturn=false
      let reentryFrame=null
      let reentryAnalysis=null
      while(Date.now()<reentryEnd){
        await sleep(700)
        const frame=await rawFrame(agent)
        let cyan=0
        for(let i=0;i<frame.decoded.data.length;i+=4){
          const red=frame.decoded.data[i],green=frame.decoded.data[i+1],blue=frame.decoded.data[i+2]
          if(red<60&&green>180&&blue>165)cyan++
        }
        if(cyan>=200){sawHomeReturn=true;continue}
        if(!sawHomeReturn)continue
        const analysis=analyzeIntradayChart(frame.decoded)
        reentryAnalysis=analysis
        if(analysis.intradayVisible){reentryFrame=frame;break}
      }
      if(!reentryFrame){
        await snap(agent,'05-detail-intraday-reentry-timeout')
        throw new Error('New detail route did not restore persisted intraday mode: '+JSON.stringify({sawHomeReturn,reentryAnalysis}))
      }
      const reentryScreenshot=saveFrame('05-detail-intraday-reentry',reentryFrame)
      report.chartModePersistenceProbe={...reentryAnalysis,sawHomeReturn,screenshot:reentryScreenshot,result:'passed'}
      note('detail','CI_NATIVE_DETAIL_INTRADAY_REENTRY_OK: fresh detail route restored the saved chart mode '+JSON.stringify(reentryAnalysis))
      report.mode='native-vela-settings-sync-dual-chart-persistence'
    }
    if(process.env.VELA_DETAIL_PROBE!=='1')report.mode='native-vela-settings-sync'
    report.result='passed'
    report.finishedAt=new Date().toISOString()
    note('navigation','NATIVE VELA PAGE LIFECYCLE PASSED, mouse events not tested')
    return
  }
  if(process.env.VELA_SCREENSHOT_MODE==='session' || process.env.VELA_SCREENSHOT_MODE==='controls'){
    // This renders the actual logged-in Home AFTER Vela storage.set/get and
    // router.replace. The test app is disposable and uses a nonfunctional fake
    // token; it cannot access the user's private data.
    await sleep(1500)
    const frame=await snap(agent,'02-session-visible')
    let green=0
    const pixels=frame.data
    for(let i=0;i<pixels.length;i+=4){
      if(pixels[i]<55 && pixels[i+1]>195 &&
          pixels[i+2]>90 && pixels[i+2]<180)green++
    }
    report.sessionProbe={greenMarkerPixels:green,
      screenshot:'02-session-visible.png',result:'not_confirmed'}
    note('session','Verified bright green logged-in marker pixels: '+green)
    if(green<900){
      throw new Error('Vela storage/get/router session transition failed: logged-in marker absent')
    }
    report.sessionProbe.result='passed'
    if(process.env.VELA_SCREENSHOT_MODE==='controls'){
      note('controls','Testing direct onclick marker in the middle of the screen')
      const clickInputs=[
        {name:'marker-normal-mouse',run:()=>press(agent,232,130,170)},
        {name:'marker-double-mouse',run:async()=>{
          await press(agent,232,130,100)
          await sleep(170)
          await press(agent,232,130,100)
        }},
        {name:'marker-display-1',run:async()=>{
          await agent.sendMouse({x:232,y:130,buttons:1,display:1})
          await sleep(170)
          await agent.sendMouse({x:232,y:130,buttons:0,display:1})
        }},
        {name:'marker-scaled-480',run:()=>press(agent,239,134,200)}
      ]
      let markerClicked=false
      for(const input of clickInputs){
        try { await input.run() }
        catch(err) { note('controls',input.name+': unavailable');continue }
        await sleep(1800)
        const shot=await snap(agent,'03-'+input.name)
        let orange=0
        for(let p=0;p<shot.data.length;p+=4){
          if(shot.data[p]>200 && shot.data[p+1]>120 &&
             shot.data[p+1]<210 && shot.data[p+2]<90)orange++
        }
        const difference=changedRatio(frame.data,shot.data,frame.width,frame.height)
        note('controls',input.name+': changed='+difference.changedRatio.toFixed(4)+', marker-orange='+orange)
        if(orange>=650 && difference.changedRatio>0.015){
          markerClicked=true
          break
        }
      }
      if(!markerClicked){
        // NuttX's ADB shell is not the Android input stack. Record whether
        // this emulator image exposes an input command; never assume it does.
        const shellTap=spawnSync('adb',['-s',serial,'shell','input tap 232 130'],{
          encoding:'utf8',timeout:6000
        })
        note('controls','NuttX adb shell input tap exit='+
          String(shellTap.status)+' available='+
          String(!shellTap.error && shellTap.status===0))
        await sleep(800)
        const adbFrame=await snap(agent,'03-adb-shell-input')
        const fromAdb=changedRatio(frame.data,adbFrame.data,frame.width,frame.height)
        note('controls','ADB input change ratio='+fromAdb.changedRatio.toFixed(4))
        const cmd=(args,ms=5000)=>{
          const run=spawnSync('xdotool',args,{encoding:'utf8',timeout:ms})
          return run.status===0 ? run.stdout.trim() : ''
        }
        const ids=cmd(['search','--onlyvisible','--name','.'])
          .split(/\s+/).filter(v=>/^\d+$/.test(v))
        const windows=ids.map(id=>{
          const metadata=cmd(['getwindowgeometry','--shell',id])
          const width=Number((metadata.match(/^WIDTH=(\d+)$/m)||[])[1])
          const height=Number((metadata.match(/^HEIGHT=(\d+)$/m)||[])[1])
          const title=cmd(['getwindowname',id]).replace(/[^\w \u4e00-\u9fff.-]/g,'').slice(0,80)
          return {id,width,height,title}
        }).filter(w=>w.width>=350&&w.height>=350&&w.width<1600&&w.height<1300)
        note('controls','Mapped Xvfb windows: '+JSON.stringify(windows))
        report.sessionProbe.x11Windows=windows
        for(const window of windows){
          if(markerClicked)break
          // X11 window geometry includes Qt UI chrome. Test a narrow set of
          // local coordinates around the actual centered marker rectangle.
          const positions=[
            {x:Math.round(window.width*0.5),y:Math.round(window.height*0.28)},
            {x:Math.round(window.width*0.5),y:Math.round(window.height*0.28)+35},
            {x:Math.round(window.width*0.5),y:Math.round(window.height*0.28)+65},
            {x:Math.round(window.width*0.5),y:Math.round(window.height*0.35)}
          ]
          for(const pos of positions){
            if(markerClicked)break
            cmd(['windowfocus',window.id])
            const move=cmd(['mousemove','--window',window.id,String(pos.x),String(pos.y)])
            const down=cmd(['mousedown','1'])
            await sleep(115)
            cmd(['mouseup','1'])
            await sleep(500)
            const shot=await snap(agent,'03-x11-'+window.id+'-'+pos.x+'-'+pos.y)
            let orange=0
            for(let pixel=0;pixel<shot.data.length;pixel+=4){
              if(shot.data[pixel]>200 && shot.data[pixel+1]>120 &&
                shot.data[pixel+1]<210 && shot.data[pixel+2]<90)orange++
            }
            note('controls','X11 '+window.title+' '+pos.x+','+pos.y+' orange='+orange)
            if(orange>=650){
              markerClicked=true
              report.sessionProbe.inputChannel='x11'
            }
          }
        }
      }
      report.sessionProbe.markerClicked=markerClicked
      if(!markerClicked){
        throw new Error('Vela gRPC, ADB and Xvfb input probes did not trigger onclick; mouse bridge unavailable in this hosted emulator')
      }
      note('controls','Direct onclick marker fired! Testing Settings/Sync navigation')
      let settingsShown=false
      const locations=[
        {name:'settings-center',x:341,y:77},
        {name:'settings-left',x:324,y:76},
        {name:'settings-bottom',x:339,y:91}
      ]
      let activeSettingsFrame=null
      for(const spot of locations){
        await press(agent,spot.x,spot.y,140)
        await sleep(2000)
        const shot=await snap(agent,'03-'+spot.name)
        let count=0
        for(let p=0;p<shot.data.length;p+=4){
          if(shot.data[p]<55 && shot.data[p+1]>195 &&
            shot.data[p+2]>90 && shot.data[p+2]<180)count++
        }
        const difference=changedRatio(frame.data,shot.data,frame.width,frame.height)
        note('controls',spot.name+': difference='+difference.changedRatio.toFixed(3)+', green='+count)
        if(count<100 && difference.changedRatio>0.075){
          settingsShown=true
          activeSettingsFrame=shot
          break
        }
      }
      if(!settingsShown){
        const fallbacks=[
          {name:'mouse-no-display',run:async()=>{
            await agent.sendMouse({x:341,y:77,buttons:1})
            await sleep(130)
            await agent.sendMouse({x:341,y:77,buttons:0})
          }},
          {name:'touch-pressed-released',run:async()=>{
            await agent.sendTouch({touches:[{x:341,y:77,identifier:0,pressure:1}],display:0})
            await sleep(140)
            await agent.sendTouch({touches:[{x:341,y:77,identifier:0,pressure:0}],display:0})
            await agent.sendTouch({touches:[],display:0})
          }},
          {name:'touch-empty-release',run:async()=>{
            await agent.sendTouch({touches:[{x:341,y:77,identifier:0}],display:0})
            await sleep(140)
            await agent.sendTouch({touches:[],display:0})
          }}
        ]
        for(const fallback of fallbacks){
          try { await fallback.run() }
          catch(error){note('controls',fallback.name+' unavailable');continue}
          await sleep(2000)
          const shot=await snap(agent,'03-'+fallback.name)
          let count=0
          for(let p=0;p<shot.data.length;p+=4){
            if(shot.data[p]<55 && shot.data[p+1]>195 &&
                shot.data[p+2]>90 && shot.data[p+2]<180)count++
          }
          const difference=changedRatio(frame.data,shot.data,frame.width,frame.height)
          note('controls',fallback.name+': difference='+difference.changedRatio.toFixed(3)+', green='+count)
          if(count<100 && difference.changedRatio>0.075){
            settingsShown=true
            activeSettingsFrame=shot
            break
          }
        }
      }
      report.sessionProbe.settingsByMouse=settingsShown
      if(!settingsShown)throw new Error('No supported emulator mouse/touch strategy opened Settings page')
      // Settings first row "同步自选", lower than the navigation header.
      let returnHome=false
      for(const spot of [{x:232,y:205},{x:210,y:219},{x:225,y:185}]){
        await press(agent,spot.x,spot.y,120)
        await sleep(1600)
        const shot=await snap(agent,'04-sync-at-'+spot.x+'-'+spot.y)
        let count=0
        for(let p=0;p<shot.data.length;p+=4){
          if(shot.data[p]<55 && shot.data[p+1]>195 &&
            shot.data[p+2]>90 && shot.data[p+2]<180)count++
        }
        const difference=changedRatio(activeSettingsFrame.data,shot.data,shot.width,shot.height)
        note('controls','Sync click: difference='+difference.changedRatio.toFixed(3)+', restored-green='+count)
        if(count>=900 && difference.changedRatio>0.075){
          returnHome=true
          break
        }
      }
      report.sessionProbe.syncByMouse=returnHome
      if(!returnHome)throw new Error('Emulator mouse click did not sync/back into logged-in Home')
      report.mode='real-vela-controls'
      report.result='passed'
      report.finishedAt=new Date().toISOString()
      note('controls','Verified actual emulator mouse click: Settings → Sync → logged-in Home')
      return
    }
    report.mode='real-vela-session-probe'
    report.result='passed'
    report.finishedAt=new Date().toISOString()
    note('session','Vela raw-string storage read + router.replace + Home loggedIn condition VERIFIED')
    return
  }
  if(process.env.VELA_SCREENSHOT_MODE==='home'){
    // The actual homepage, with no test credentials. This validates Vela page
    // startup and visible rendering, not mouse/touch handling or network.
    report.mode='home-render'
    report.result='passed'
    report.homeScreenshot=report.screenshots[report.screenshots.length-1].filename
    report.finishedAt=new Date().toISOString()
    note('home','Stock Watch home rendered; real S5 tapping and HTTPS are NOT certified')
    return
  }
  if(process.env.VELA_SCREENSHOT_MODE==='keyboard'){
    report.mode='keyboard-preview'
    const keySurface=keyboardSurfaceRatio(opened.data,opened.width,opened.height)
    report.keyboardPreview={
      screenshot:report.screenshots[report.screenshots.length-1].filename,
      darkTopRatio:lastDark,
      visibleRatio:report.openVisual.visibleRatio,
      changedRatio:report.openVisual.changedRatio,
      keyboardSurfaceRatio:keySurface
    }
    note('preview','Keyboard gray surface ratio: '+keySurface)
    if(keySurface<0.18 || report.openVisual.visibleRatio<0.025) {
      throw new Error('Keyboard not visible: gray key surfaces or labels missing')
    }
    report.result='passed'
    report.finishedAt=new Date().toISOString()
    note('preview','Vela keyboard preview launched; screenshot evidence saved. Does not prove input interactions.')
    return
  }
  // The screenshot has 466px physical resolution; scale the designed 480px
  // touch targets. Try the middle of the real login button, then settings.
  // Do not report a pass for another animated watch-face frame.
  note('interaction','Waiting for first-page event handlers to become active')
  await sleep(4000)
  const factor=opened.width/(Number(manifest.config&&manifest.config.designWidth)||480)
  const points=[
    {name:'login-center',x:240,y:332,hold:300},
    {name:'login-offset',x:218,y:329,hold:550},
    {name:'settings',x:339,y:77,hold:300}
  ]
  let navigated=false
  for(const item of points){
    const x=Math.round(item.x*factor),y=Math.round(item.y*factor)
    note('interaction','Click '+item.name+' at '+x+','+y)
    await press(agent,x,y,item.hold)
    await sleep(2400)
    const frame=await snap(agent,'02-'+item.name)
    const diff=changedRatio(opened.data,frame.data,opened.width,opened.height)
    const top=darkTopRatio(frame.data,frame.width,frame.height)
    report.clickVisual={...diff,darkTopRatio:top,point:item.name}
    note('interaction','After '+item.name+': '+JSON.stringify(report.clickVisual))
    if(diff.changedRatio>=0.075 && top>=0.55){
      navigated=true
      break
    }
  }
  if(!navigated && typeof agent.sendTouch==='function'){
    note('interaction','Fallback touch event over login button')
    const x=Math.round(240*factor),y=Math.round(330*factor)
    await agent.sendTouch({touches:[{x,y,identifier:0,pressure:1}],display:0})
    await sleep(300)
    await agent.sendTouch({touches:[],display:0})
    await sleep(2200)
    const frame=await snap(agent,'02-touch')
    const diff=changedRatio(opened.data,frame.data,opened.width,opened.height)
    const top=darkTopRatio(frame.data,frame.width,frame.height)
    report.clickVisual={...diff,darkTopRatio:top,point:'fallback-touch'}
    note('interaction','After touch: '+JSON.stringify(report.clickVisual))
    navigated=diff.changedRatio>=0.075 && top>=0.55
  }
  if(!navigated) {
    throw new Error('Stock Watch home rendered but neither mouse clicks nor touch navigated. Inspect screenshots and Vela event logs.')
  }
  report.result='passed'
  report.finishedAt=new Date().toISOString()
  note('done','UI rendered and responded to click. Not a physical S5 test.')
}
main().catch(error=>{
  report.result='failed'
  report.error=String(error&&error.stack||error)
  console.error(report.error)
  process.exitCode=1
}).finally(()=>{
  persist()
  if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,
    '\n### Vela Linux UI smoke\n\n**'+report.result.toUpperCase()+'**. '+(report.error||'See screenshots in vela-linux-smoke artifact')+'\n')
  // The emulator process keeps handles open; let Actions terminate the VM after evidence is written.
  setTimeout(()=>process.exit(process.exitCode||0),1000)
})
