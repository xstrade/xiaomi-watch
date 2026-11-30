'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const vm = require('node:vm')
const root = path.resolve(__dirname,'..')
const ci = path.resolve(root,'../../scripts/vela-ci')
const { prepareNavigation } = require(path.join(ci,'prepare-navigation-probe.cjs'))
const { replaceOnce } = require(path.join(ci,'prepare-session-probe.cjs'))
const { checkGrid } = require(path.join(ci,'grid-check.cjs'))
const home = fs.readFileSync(path.join(root,'src/pages/index/index.ux'),'utf8')
function script(ux) { return ux.split('<script>')[1].split('</script>')[0].replace(/^\s*import .*$/gm,'').replace('export default','module.exports =') }
function style(source, name) {
  const match = source.match(new RegExp('\\.'+name+'\\s*\\{([^}]+)\\}'))
  assert.ok(match,name)
  return match[1]
}
function px(css, key) { return Number(css.match(new RegExp('(?:^|;)\\s*'+key+':\\s*(\\d+)px'))?.[1]) }
function insideCircle(x,y,w,h) {
  for(const a of [x,x+w]) for(const b of [y,y+h]) assert.ok(Math.hypot(a-240,b-240)<=240,'outside round safe area')
}
test('home has fixed controls, no refresh, and unfilled text cells',()=>{
  for(const name of ['top-bar','content-area','empty-area']) assert.match(style(home,name),/position:\s*absolute/)
  const header=style(home,'top-bar')
  insideCircle(px(header,'left'),px(header,'top'),px(header,'width'),px(header,'height'))
  assert.doesNotMatch(style(home,'stock-card'),/background/)
  assert.doesNotMatch(style(home,'stock-change'),/background/)
  assert.doesNotMatch(home.split('</template>')[0],/refresh-button|stock-price|stock-code|sparkline|[▲▼⚙]/)
})
test('computed circular cells preserve every stock across pages and remain inside the screen',()=>{
  const env={fetch:{},createMarketFetch:n=>n,module:{exports:{}}};vm.runInNewContext(script(home),env)
  for(const n of [0,1,2,3,8,9,10,13,14,15,43,200]){
    const stocks=Array.from({length:n},(_,i)=>({id:'test-'+i,name:'Example '+i}))
    const all=[]
    for(let stockPage=0;stockPage<Math.ceil(n/14);stockPage++){
      const cells=env.module.exports.computed.layoutCells.call({stocks,stockPage})
      all.push(...Array.from(cells,c=>c.id))
      for(const c of cells)insideCircle(c.left,c.top,c.width,c.height)
      assert.ok(cells.length<=14)
    }
    assert.deepEqual(all,stocks.map(s=>s.id))
  }
})
test('native fixture anchors compile, stay out of layout and never touch production source',()=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'vela-layout-'))
  const original=home
  try {
    for(const page of ['index','login','settings']) fs.mkdirSync(path.join(temp,'pages',page),{recursive:true})
    fs.writeFileSync(path.join(temp,'manifest.json'),JSON.stringify({package:'com.xstrade.s4stocks',router:{entry:'pages/index'}}))
    fs.writeFileSync(path.join(temp,'pages/index/index.ux'),home)
    // Minimal patch-contract fixtures, not a substitute for the native route run.
    fs.writeFileSync(path.join(temp,'pages/login/login.ux'),'<script>\nexport default {\n  onShow () { this.checkSession() },\n}\n</script>')
    fs.writeFileSync(path.join(temp,'pages/settings/settings.ux'),`<script>
export default {
  private: {
    loggedIn: false,
  },
  readAccount () {
    const self = this
    function success () {
        self.loggedIn = !!self.token
        self.accountLabel = self.loggedIn ? '账户已连接' : '尚未登录'
    }
  },
  goBack () {
    router.back()
  }
}
</script>`)
    prepareNavigation(temp)
    for(const page of ['index','login','settings']) new vm.Script(script(fs.readFileSync(path.join(temp,'pages',page,page+'.ux'),'utf8')))
    const patched=fs.readFileSync(path.join(temp,'pages/index/index.ux'),'utf8')
    for(const name of ['ci-session-marker','ci-route-success']) {
      const css=style(patched,name)
      assert.match(css,/position:absolute/)
      insideCircle(px(css,'left'),px(css,'top'),px(css,'width'),px(css,'height'))
    }
    assert.match(patched,/CI_NATIVE_GRID_GROUPS_OK/)
    assert.match(patched,/this.nextGroup\(\)/)
    assert.match(patched,/this.previousGroup\(\)/)
    assert.throws(()=>prepareNavigation(temp),/clean production/)
    assert.equal(fs.readFileSync(path.join(root,'src/pages/index/index.ux'),'utf8'),original)
    assert.doesNotMatch(original,/CI_DUMMY|ci-route-success|测试一组/)
  } finally { fs.rmSync(temp,{recursive:true,force:true}) }
})
test('fixture anchors fail closed when absent or ambiguous',()=>{
  assert.throws(()=>replaceOnce('none','anchor','x','test'),/unsafe/)
  assert.throws(()=>replaceOnce('anchor anchor','anchor','x','test'),/unsafe/)
})
function paint(frame,rect,color) {
  const scale=frame.width/480
  for(let y=Math.ceil(rect[1]*scale);y<Math.floor(rect[3]*scale);y++) for(let x=Math.ceil(rect[0]*scale);x<Math.floor(rect[2]*scale);x++) {
    const i=(y*frame.width+x)*4
    frame.data.set([...color,255],i)
  }
}
function goodFrame(size) {
  const frame={width:size,height:size,data:Buffer.alloc(size*size*4)}
  paint(frame,[0,0,480,480],[14,17,22])
  paint(frame,[190,64,270,76],[243,246,250])
  const counts=[3,4,4,3]
  for(let c=0;c<4;c++)for(let r=0;r<counts[c];r++){
    const y=counts[c]===4 ? Math.round(96+r*269/3) : 129+r*78
    const farY=Math.max(Math.abs(y-240),Math.abs(y+66-240))
    const x=Math.max(22+c*111,Math.ceil(240-Math.sqrt(234*234-farY*farY)))
    paint(frame,[x+8,y+6,x+80,y+24],[243,246,250])
    paint(frame,[x+8,y+34,x+80,y+52],c%2?[53,178,122]:[232,92,103])
  }
  return frame
}
test('grid screenshot assertions support 480 and scaled 466 screens',()=>{
  for(const size of [480,466]) assert.equal(checkGrid(goodFrame(size)).result,'passed')
})
test('marker-only, clipped last row, missing right column and moved header all fail',()=>{
  const empty={width:466,height:466,data:Buffer.alloc(466*466*4)}
  paint(empty,[100,100,350,140],[0,234,207])
  assert.equal(checkGrid(empty).result,'failed')
  for(const rect of [[133,365,236,431],[355,129,458,351],[149,60,331,88]]) {
    const frame=goodFrame(466)
    paint(frame,rect,[14,17,22])
    assert.equal(checkGrid(frame).result,'failed')
  }
})
