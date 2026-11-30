#!/usr/bin/env node
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const reportDir = path.resolve(process.env.VELA_REPORT_DIR || 'reports/vela-linux')
fs.mkdirSync(reportDir,{recursive:true})
function which(cmd) {
  const p=spawnSync('which',[cmd],{encoding:'utf8',timeout:3000})
  return p.status===0?p.stdout.trim():null
}
let kvmPresent=false,kvmAccessible=false
try {fs.statSync('/dev/kvm');kvmPresent=true} catch {}
try {fs.accessSync('/dev/kvm',fs.constants.R_OK|fs.constants.W_OK);kvmAccessible=true} catch {}
const record={
  timestamp:new Date().toISOString(),platform:os.platform(),arch:os.arch(),release:os.release(),
  cpuCount:os.cpus().length,totalMemoryGiB:Math.round(os.totalmem()/1024**3*10)/10,
  kvmPresent,kvmAccessible,kvmReady:kvmPresent&&kvmAccessible,
  tools:{adb:which('adb'),qemu:which('qemu-system-arm'),xvfb:which('Xvfb')},
  image:'vela-miwear-watch-5.0',simulatorExecuted:false,
  note:'This only probes the Linux runner. It does not verify an app UI.'
}
fs.writeFileSync(path.join(reportDir,'preflight.json'),JSON.stringify(record,null,2)+'\n')
if(process.env.GITHUB_OUTPUT)fs.appendFileSync(process.env.GITHUB_OUTPUT,'kvm_ready='+record.kvmReady+'\n')
if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,
  '\n### Linux Vela emulator preflight\n\nKVM available: **'+record.kvmReady+'**. Simulator started: **NO**.\n\nSee artifact preflight.json.\n')
console.log(JSON.stringify(record,null,2))
