'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const vm=require('node:vm')
const home=fs.readFileSync(path.join(__dirname,'../src/pages/index/index.ux'),'utf8')
const source=home.split('<script>')[1].split('</script>')[0]
  .replace(/^\s*import .*$/gm,'').replace('export default','module.exports =')
const env={createMarketFetch: native=>native,fetch:{},module:{exports:{}}}
vm.runInNewContext(source+';module.exports.roundCells=roundCells',env)
const layout=n=>env.module.exports.roundCells(Array.from({length:n},(_,i)=>({id:'s'+i,name:'较长示例股票名称',changeText:'-10.00%'})),0)
test('name and percentage sizes are exactly 2px larger in every density',()=>{
  for(const [n,nameSize,valueSize] of [[1,29,32],[2,24,27],[8,24,27],[9,20,23],[14,20,23]]) {
    for(const c of layout(n)) {
      assert.equal(c.nameSize,nameSize)
      assert.equal(c.valueSize,valueSize)
      assert.ok(c.nameHeight>=c.nameSize+6)
      assert.ok(c.valueHeight>=c.valueSize+6)
      assert.ok(c.nameHeight+c.valueHeight<=c.height)
    }
  }
})
test('four-column side margin and centre-column bottom margin are halved',()=>{
  const cells=layout(14)
  assert.equal(Math.min(...cells.map(c=>c.left)),22)
  assert.equal(480-Math.max(...cells.map(c=>c.left+c.width)),22)
  assert.equal(480-Math.max(...cells.map(c=>c.top+c.height)),49)
  assert.deepEqual([0,1,2,3].map(col=>cells.filter(c=>c.column===col).length),[3,4,4,3])
  const side=cells.filter(c=>c.column===0).sort((a,b)=>a.top-b.top)
  assert.ok(side[0].left>side[1].left,'outer row must taper around the circular edge')
  assert.ok(side[2].left>side[1].left)
})
test('all 1-200 counts retain a 6px circular inset and readable line boxes',()=>{
  for(let n=1;n<=200;n++) {
    const stocks=Array.from({length:n},(_,i)=>({id:i}))
    for(let page=0;page<Math.ceil(n/14);page++) {
      for(const c of env.module.exports.roundCells(stocks,page)) {
        for(const x of [c.left,c.left+c.width])for(const y of [c.top,c.top+c.height])
          assert.ok(Math.hypot(x-240,y-240)<=234+1e-6)
        assert.ok(c.width>=80)
        assert.ok(c.nameHeight+c.valueHeight<=c.height)
        assert.ok(c.top>=96,'header must remain unobstructed')
      }
    }
  }
})
test('dynamic line boxes keep long names ellipsized and do not restore buttons or backgrounds',()=>{
  assert.match(home,/height: \{\{\$item.nameHeight\}\}px/)
  assert.match(home,/height: \{\{\$item.valueHeight\}\}px/)
  for(const selector of ['stock-name','stock-change']) {
    const style=home.match(new RegExp('\\.'+selector+'\\s*\\{([^}]+)\\}'))[1]
    assert.match(style,/flex-shrink: 0/)
    assert.match(style,/lines: 1/)
    assert.match(style,/text-overflow: ellipsis/)
    assert.doesNotMatch(style,/background/)
  }
  assert.doesNotMatch(home.split('</template>')[0],/refresh-button|stock-price|stock-code|sparkline/)
})
