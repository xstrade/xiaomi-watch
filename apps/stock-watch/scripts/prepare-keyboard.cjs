#!/usr/bin/env node
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {execFileSync} = require('node:child_process')

// Official Xiaomi Vela docs link to this MIT component. Exact commit is pinned.
const revision = '67338b1e16ee3c72f3ec3c9f3756b4f8746672fe'
const url = 'https://github.com/NEORUAA/Vela_input_method.git'
const dest = path.resolve(__dirname, '../src/components/InputMethod')
const target = path.join(dest, 'InputMethod.ux')
if (fs.existsSync(target)) process.exit(0)
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vela-keyboard-'))
function git(...args) {
  return execFileSync('git', args, {encoding:'utf8',timeout:150000,stdio:['ignore','pipe','pipe']}).trim()
}
try {
  git('init','-q',dir)
  git('-C',dir,'remote','add','origin',url)
  git('-C',dir,'fetch','--depth=1','origin',revision)
  git('-C',dir,'checkout','-q','--detach','FETCH_HEAD')
  if (git('-C',dir,'rev-parse','HEAD') !== revision) throw new Error('Keyboard revision mismatch')
  const source=path.join(dir,'components/InputMethod')
  if(!fs.existsSync(path.join(source,'InputMethod.ux'))) throw new Error('Keyboard source missing')
  fs.mkdirSync(path.dirname(dest), {recursive:true})
  fs.cpSync(source,dest,{recursive:true})
  const ux=fs.readFileSync(target,'utf8')
  if(!ux.includes('lang: "cn"')) throw new Error('Keyboard language default has changed')
  fs.writeFileSync(target,ux.replace('lang: "cn"','lang: "en"'))
  fs.copyFileSync(path.join(dir,'LICENSE'),path.join(dest,'LICENSE'))
  console.log('Prepared pinned circular keyboard '+revision.slice(0,12))
} finally {
  fs.rmSync(dir,{recursive:true,force:true})
}
