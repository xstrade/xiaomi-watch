'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const vm=require('node:vm')
const root=path.resolve(__dirname,'..')
const home=fs.readFileSync(path.join(root,'src/pages/index/index.ux'),'utf8')
const source=home.split('<script>')[1].split('</script>')[0].replace(/^\s*import .*$/gm,'').replace('export default','module.exports =')
const ctx={fetch:{},createMarketFetch:n=>n,module:{exports:{}}};vm.runInNewContext(source+';module.exports.roundCells=roundCells',ctx)
const {trailingDots}=require(path.resolve(root,'../../scripts/vela-ci/grid-check.cjs'))
test('separate percent unit preserves signs and all decimals at enlarged numeric size',()=>{
  const values=['+10.25%','-10.25%','+0.01%','-0.01%','0.00%','--','+100.00%']
  const rows=ctx.module.exports.roundCells(Array.from({length:14},(_,i)=>({id:i,changeText:values[i%values.length]})),0)
  for(const row of rows) {
    assert.equal(row.changeSign+row.changeNumber+row.changeUnit,row.changeText)
    assert.equal(row.valueSize,23)
    assert.equal(row.unitSize,16)
  }
  for(const n of [1,2,8])for(const row of ctx.module.exports.roundCells(Array.from({length:n},(_,i)=>({id:i,changeText:'-10.25%'})),0))
    assert.equal(row.unitSize,row.valueSize)
  assert.match(home,/<span[^>]*valueSize[\s\S]*changeNumber/)
  assert.match(home,/<span[^>]*unitSize[\s\S]*changeUnit/)
})
test('pixel gate rejects baseline ellipsis but accepts full-height unit strokes',()=>{
  const frame={width:480,height:480,data:Buffer.alloc(480*480*4)}
  const paint=(x,y,w,h)=>{for(let b=y;b<y+h;b++)for(let a=x;a<x+w;a++)frame.data.set([232,92,103,255],(b*480+a)*4)}
  paint(20,50,40,20)
  for(const x of [70,76,82])paint(x,67,3,3)
  const isRed=(r,g,b)=>r===232&&g===92&&b===103
  assert.equal(trailingDots(frame,[10,40,100,80],isRed),true)
  paint(82,54,3,13)
  assert.equal(trailingDots(frame,[10,40,100,80],isRed),false)
})
