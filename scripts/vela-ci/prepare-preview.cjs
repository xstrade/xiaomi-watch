#!/usr/bin/env node
// CI-only render fixture. NEVER commit the mutated manifest/page or publish its RPK.
const fs=require('node:fs')
const path=require('node:path')
const root=path.resolve(__dirname,'../../apps/stock-watch/src')
const manifestPath=path.join(root,'manifest.json')
const loginPath=path.join(root,'pages/login/login.ux')
const manifest=JSON.parse(fs.readFileSync(manifestPath,'utf8'))
manifest.package='com.xstrade.preview.keyboard'
manifest.name='输入法预览'
manifest.router.entry='pages/login'
fs.writeFileSync(manifestPath,JSON.stringify(manifest,null,2)+'\n')
let page=fs.readFileSync(loginPath,'utf8')
if(!page.includes("ready: false")||!page.includes("editing: false"))throw new Error('Preview cannot locate expected login state')
page=page.replace('ready: false','ready: true').replace('editing: false','editing: true')
fs.writeFileSync(loginPath,page)
console.log('Preview-only: login is initial page with keyboard opened. No credentials injected.')
