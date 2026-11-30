const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const vm=require('node:vm')
const source=fs.readFileSync('src/services/quotes.js','utf8').replace(/export /g,'')
  +'\n globalThis.exports={buildQuoteUrl,normalizeQuotes,splitQuotes,MAX_BATCH}'
const ctx={globalThis:{}}
vm.runInNewContext(source,ctx)
const {buildQuoteUrl,normalizeQuotes,splitQuotes,MAX_BATCH}=ctx.globalThis.exports
const list=[{market:1,code:'600000',name:'示例上海'},{market:0,code:'000001',name:'示例深圳'}]
test('EastMoney batch URL preserves leading zeros and has all fields',()=>{
  const url=decodeURIComponent(buildQuoteUrl(list))
  assert.match(url,/push2\.eastmoney\.com/)
  assert.match(url,/1\.600000,0\.000001/)
  assert.match(url,/fltt=2/)
  assert.match(url,/fields=f2,f3,f4,f12,f13,f14,f18/)
})
test('splitQuotes handles empty, boundary and multi-batch',()=>{
  const arr=Array.from({length:87},(_,i)=>({market:1,code:String(600000+i)}))
  const parts=splitQuotes(arr)
  assert.equal(parts.length,3)
  assert.equal(parts[0].length,40)
  assert.equal(parts[1].length,40)
  assert.equal(parts[2].length,7)
  assert.equal(splitQuotes([]).length,0)
  assert.equal(MAX_BATCH,40)
})
test('invalid inputs and oversized batch are rejected',()=>{
  assert.throws(()=>buildQuoteUrl([]))
  assert.throws(()=>buildQuoteUrl(Array(41).fill(list[0])))
  assert.throws(()=>buildQuoteUrl([{market:'bad',code:';'}]))
  assert.throws(()=>splitQuotes(null))
  assert.throws(()=>splitQuotes(list,0))
  assert.throws(()=>splitQuotes(list,41))
})
test('maps numbers in original order regardless of provider ordering',()=>{
  const x=normalizeQuotes({data:{diff:[
    {f13:0,f12:'000001',f14:'深圳',f2:11.26,f3:-0.4,f4:-0.05,f18:11.31},
    {f13:1,f12:'600000',f14:'上海',f2:10.25,f3:1.23,f4:0.12,f18:10.13}
  ]}},list)
  assert.equal(x[0].price,'10.25')
  assert.equal(x[0].changeText,'+1.23%')
  assert.equal(x[0].trend,'up')
  assert.equal(x[1].trend,'down')
})
test('legitimate -1% move is valid, not an invalid placeholder',()=>{
  const x=normalizeQuotes({data:{diff:[
    {f13:1,f12:'600000',f2:9.99,f3:-1,f4:-0.1,f18:10.09}
  ]}},list)
  assert.equal(x[0].changeText,'-1.00%')
  assert.equal(x[0].available,true)
})
test('suspended stock falls back to prior close without inventing a live rise',()=>{
  const x=normalizeQuotes({data:{diff:[
    {f13:1,f12:'600000',f2:0,f3:0,f4:0,f18:9.88}
  ]}},list)
  assert.equal(x[0].price,'9.88')
  assert.equal(x[0].suspended,true)
})
test('missing/null numeric fields never display a fake 0 price or 0% change',()=>{
  const x=normalizeQuotes({data:{diff:[
    {f13:1,f12:'600000',f2:null,f3:null,f4:null,f18:null}
  ]}},list)
  assert.equal(x[0].price,'--')
  assert.equal(x[0].changeText,'--')
  assert.equal(x[0].available,false)
})
test('provider diff dictionary form is supported',()=>{
  const x=normalizeQuotes({data:{diff:{0:{f13:1,f12:'600000',f2:9,f3:1,f4:0.1}}}},list)
  assert.equal(x[0].price,'9.00')
})
test('empty provider response uses unavailable placeholders and retains symbols',()=>{
  const x=normalizeQuotes({},list)
  assert.equal(x.length,2)
  assert.equal(x[0].available,false)
  assert.equal(x[0].name,'示例上海')
  assert.equal(x[0].price,'--')
})
test('small prices use three decimals',()=>{
  const x=normalizeQuotes({data:{diff:[{f13:1,f12:'600000',f2:0.8888,f3:0.23}]}},list)
  assert.equal(x[0].price,'0.889')
})
