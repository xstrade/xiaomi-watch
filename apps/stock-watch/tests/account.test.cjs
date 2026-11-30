const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const vm=require('node:vm')
const source=fs.readFileSync('src/services/account.js','utf8').replace(/export (const|function)/g,'$1')
  +'\n globalThis.exportsToTest={LOGIN_URL,POSITIONS_URL,parseResponse,parsePositions}'
const ctx={globalThis:{}}
vm.runInNewContext(source,ctx)
const {LOGIN_URL,POSITIONS_URL,parseResponse,parsePositions}=ctx.globalThis.exportsToTest

test('uses currently deployed login and stock position endpoints',()=>{
  assert.equal(LOGIN_URL,'https://api.hqzs.top/apis/account/login')
  assert.equal(POSITIONS_URL,'https://api.hqzs.top/apis/position/info?type=1')
})
test('extracts Nest token and rejects HTTP or business errors',()=>{
  assert.equal(parseResponse({code:200,data:{status:'000',data:{token:'example'}}}).token,'example')
  assert.equal(parseResponse({code:200,data:JSON.stringify({status:'000',data:{token:'example'}})}).token,'example')
  assert.throws(()=>parseResponse({code:401,data:{status:'401'}}))
  assert.throws(()=>parseResponse({code:200,data:{status:'401',message:'未授权'}}))
})
test('selects curGroup stock positions and preserves quote market codes and ordering',()=>{
  const data={curGroup:2,groups:[
    {group_id:1,group_type:1,isDefault:1,position:[{info_type:1,info_code:'600519',info_market:1,info_name:'茅台',info_sort:1}]},
    {group_id:2,group_type:1,isDefault:0,group_name:'我的自选',position:[
      {info_type:1,info_code:'000001',info_market:0,info_exchange:2,info_name:'平安银行',info_sort:8},
      {info_type:1,info_code:'600000',info_market:1,info_exchange:1,info_name:'浦发银行',info_sort:2},
      {info_type:1,info_code:'600000',info_market:1,info_exchange:1,info_name:'重复',info_sort:5},
      {info_type:2,info_code:'017223',info_market:0,info_name:'基金',info_sort:0}
    ]}
  ]}
  const result=parsePositions(data)
  assert.equal(result.groupName,'我的自选')
  assert.equal(result.symbols.length,2)
  assert.equal(result.symbols[0].code,'600000')
  assert.equal(result.symbols[0].market,1)
  assert.equal(result.symbols[1].code,'000001')
  assert.equal(result.symbols[1].market,0)
  assert.equal(result.symbols[1].name,'平安银行')
})
test('falls back to default stock group if curGroup points to a fund group',()=>{
  const result=parsePositions({curGroup:9,groups:[
    {group_id:9,group_type:2,position:[{info_type:2,info_code:'017223'}]},
    {group_id:3,group_name:'股票',group_type:1,isDefault:1,position:[
      {info_type:1,info_code:'600519',info_exchange:1,info_market:null,info_name:'示例A'},
      {info_type:1,info_code:'300750',info_exchange:2,info_market:undefined,info_name:'示例B'}
    ]}
  ]})
  assert.equal(result.groupName,'股票')
  assert.equal(result.symbols.length,2)
  assert.equal(result.symbols[0].market,1)
  assert.equal(result.symbols[1].market,0)
})
test('null positions are an empty list, malformed response is rejected',()=>{
  const result=parsePositions({curGroup:1,groups:[{group_id:1,group_type:1,position:null}]})
  assert.equal(result.symbols.length,0)
  assert.equal(parsePositions({curGroup:null,groups:[]}).symbols.length,0)
  assert.throws(()=>parsePositions({payload:{tables:{}}}))
  assert.throws(()=>parsePositions(null))
})
test('filters unsupported quote identifiers and unknown markets',()=>{
  const result=parsePositions({curGroup:1,groups:[{group_id:1,group_type:1,position:[
    {info_type:1,info_market:null,info_exchange:null,info_code:'600000'},
    {info_type:1,info_market:1,info_code:'6;rm'},
    {info_type:1,info_market:1,info_code:'600000'}
  ]}]})
  assert.equal(result.symbols.length,1)
  assert.equal(result.symbols[0].code,'600000')
})

test('expiry marks HTTP 401 and business auth errors for token reset',()=>{
  for(const response of [
    {code:401,data:{status:'401'}},
    {code:200,data:{status:'001',message:'需要登录'}},
    {code:200,data:{status:'002',message:'令牌失效'}}
  ]){
    try{parseResponse(response);assert.fail('expected error')}
    catch(err){assert.equal(err.authExpired,true)}
  }
  try{parseResponse({code:503,data:{status:'500'}});assert.fail('must throw')}
  catch(err){assert.equal(err.authExpired,false)}
})
test('mainland quote markets normalize exchange code 2 and 3',()=>{
  const data={curGroup:1,groups:[{group_id:1,group_type:1,position:[
    {info_type:1,info_market:2,info_exchange:2,info_code:'000001',info_name:'测试深圳'},
    {info_type:1,info_market:3,info_exchange:3,info_code:'920000',info_name:'测试北京'},
    {info_type:1,info_market:1,info_code:'600000',info_name:'测试上海'}
  ]}]}
  const x=parsePositions(data)
  assert.equal(x.symbols[0].market,0)
  assert.equal(x.symbols[1].market,0)
  assert.equal(x.symbols[2].market,1)
})

test('exposes stock-only groups and allows explicit selection without changing backend state',()=>{
 const p={curGroup:1,groups:[
  {group_id:1,group_type:1,group_name:'默认',position:[{info_type:1,info_market:1,info_code:'600000'}]},
  {group_id:2,group_type:1,group_name:'观察',position:[{info_type:1,info_market:0,info_code:'000001'}]},
  {group_id:3,group_type:2,group_name:'基金',position:[]}
 ]}
 const first=parsePositions(p)
 assert.equal(first.groups.length,2)
 assert.equal(first.groupId,1)
 const second=parsePositions(p,2)
 assert.equal(second.groupName,'观察')
 assert.equal(second.symbols[0].code,'000001')
 assert.equal(p.curGroup,1)
})
