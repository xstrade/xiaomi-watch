const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')

const ux = fs.readFileSync('src/pages/login/login.ux','utf8')
const sessionSource = fs.readFileSync('src/services/session.js','utf8')
  .replace(/export (const|function) /g,'$1 ') + '\n globalThis.readValue = readStoredValue'
const sctx={globalThis:{}}
vm.runInNewContext(sessionSource,sctx)
const source = ux.split('<script>')[1].split('</script>')[0]
  .replace(/^import .*$/gm,'')
  .replace('export default','module.exports =')

function create(options={}) {
  let backs=0, route='', request=null, stored=null
  const env={
    module:{exports:{}},
    router:{back(){ backs++ },replace({uri}){ backs++; route=uri }},
    storage:{
      get({success}) {success(stored || options.token || '')},
      set({value,success}) {stored=value;success()}
    },
    LOGIN_URL:'https://api.hqzs.top/apis/account/login',
    readStoredValue:sctx.globalThis.readValue,
    parseResponse:response=>response.data,
    fetch:{fetch(args){ request=args; if(options.reply)args.success({code:200,data:options.reply}) }}
  }
  vm.runInNewContext(source,env)
  const def=env.module.exports
  const page=Object.assign({},def.private,def)
  return {page, get backs(){return backs},get route(){return route},get request(){return request},get stored(){return stored}}
}
test('first login step prompts for an account with empty credentials',()=>{
  const app=create()
  assert.equal(app.page.username,'')
  assert.equal(app.page.displayValue,'请输入账号')
  assert.equal(app.page.password,'')
  assert.equal(app.page.step,'account')
  assert.equal(app.page.ready,false)
  app.page.onShow()
  assert.equal(app.page.ready,true)
})
test('saved token skips login entirely',()=>{
  const app=create({token:'session'})
  app.page.onShow()
  assert.equal(app.backs,1)
  assert.equal(app.route,'/pages/index')
  assert.equal(app.request,null)
})
test('keyboard complete/delete update current field without storing password',()=>{
  const app=create()
  app.page.onShow()
  app.page.edit()
  app.page.onComplete({detail:{content:'dummy-account1'}})
  assert.equal(app.page.username,'dummy-account1')
  app.page.onDelete()
  assert.equal(app.page.username,'dummy-account')
  app.page.finishEditing()
  app.page.next()
  assert.equal(app.page.step,'password')
  app.page.edit()
  app.page.onComplete({detail:{content:'a'}})
  app.page.onComplete({detail:{content:'7'}})
  assert.equal(app.page.password,'a7')
  assert.equal(app.page.displayValue,'●●')
  app.page.onDelete()
  assert.equal(app.page.password,'a')
  app.page.finishEditing()
  app.page.previous()
  assert.equal(app.page.step,'account')
})
test('successful mocked login only persists token and clears password',()=>{
  const app=create({reply:{token:'session-new'}})
  app.page.onShow()
  app.page.edit()
  app.page.onComplete({detail:{content:'dummy-account'}})
  app.page.finishEditing()
  app.page.next()
  app.page.edit()
  app.page.onComplete({detail:{content:'test-password-not-real'}})
  app.page.finishEditing()
  app.page.next()
  assert.equal(app.request.method,'POST')
  const body=JSON.parse(app.request.data)
  assert.equal(body.account,'dummy-account')
  assert.equal(body.password,'test-password-not-real')
  assert.equal('username' in body,false)
  assert.equal(app.request.url,'https://api.hqzs.top/apis/account/login')
  assert.equal(app.stored,'session-new')
  assert.equal(app.page.password,'')
  assert.equal(app.backs,1)
  assert.equal(app.route,'/pages/index')
})
test('component comes from official-listed MIT extension rather than hand-made keys',()=>{
  assert.match(ux, /<import name="input-method"/)
  assert.match(ux, /<input-method/)
  assert.match(ux, /@complete="onComplete"/)
  assert.match(ux, /@delete="onDelete"/)
  assert.match(ux, /screentype="circle"/)
  assert.doesNotMatch(ux, /<div class="key"/)
  assert.match(ux, /username:\s*''/)
  assert.match(ux, /password:\s*''/)
})
