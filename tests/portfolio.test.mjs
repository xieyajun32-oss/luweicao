import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { onRequest } from '../functions/api/investments/portfolio.js';
import { cookieName, issueSession } from '../lib/owner-auth.js';
import { monthInChina, netReturn, normalizeHoldings, previousMonth, valueHoldings, withManualMarket } from '../static/system/portfolio-model.js';

const sql=new DatabaseSync(':memory:');
function prepare(query){
 let args=[];
 return {bind(...values){args=values;return this},
  async run(){return {meta:{changes:Number(sql.prepare(query).run(...args).changes)}}},
  async first(){return sql.prepare(query).get(...args)??null},
  async all(){return {results:sql.prepare(query).all(...args)}}};
}
const env={OWNER_LOGIN_SECRET:'synthetic-test-session-secret',PORTFOLIO_TWELVE_DATA_KEY:'synthetic-market-key',PRIVATE_DB:{
 prepare,async batch(items){
  sql.exec('BEGIN');
  try{const results=[];for(const item of items)results.push(await item.run());sql.exec('COMMIT');return results;}
  catch(error){sql.exec('ROLLBACK');throw error;}
 }
}};
const token=await issueSession(env,'example.test');
async function call(method='GET',body,{signed=true,origin='https://example.test'}={}){
 const headers={Origin:origin};
 if(signed)headers.Cookie=cookieName+'='+token;
 const response=await onRequest({env,request:new Request('https://example.test/api/investments/portfolio',{method,headers,body:body?JSON.stringify(body):undefined})});
 assert.equal(response.headers.get('Cache-Control'),'no-store');
 return {status:response.status,...await response.json()};
}
let fail=false;const requested=[];
globalThis.fetch=async input=>{
 const url=new URL(input);requested.push(url);
 if(fail)return new Response('',{status:503});
 if(url.hostname==='api.frankfurter.dev')return Response.json({base:'USD',date:'2020-05-01',rates:{CNY:7,HKD:7.8}});
 if(url.hostname==='api.twelvedata.com'){
  const hk=url.searchParams.has('mic_code');
  assert.equal(url.searchParams.get('symbol'),hk?'0700':'NVDA');
  return Response.json({meta:{currency:hk?'HKD':'USD'},values:[{datetime:'2020-05-01',close:hk?'60':'12'}]});
 }
 if(url.hostname==='api.kraken.com'){
  const pair=url.searchParams.get('pair');
  return Response.json({error:[],result:{[pair]:[[{'XBTUSD':'20','ETHUSD':'5','USDTUSD':'0.98'}[pair],1,Date.parse('2020-05-01T12:00:00Z')/1000]],last:'fixture'}});
 }
 const pair=url.pathname.split('/')[2];
 return Response.json({price:{'BTC-USD':'20','ETH-USD':'5','USDT-USD':'0.98'}[pair],time:'2020-05-01T12:00:00Z'});
};
const cash={id:'cash',asset:'港币',quantity:780,platform:'示例券商',platformType:'券商',cashKind:'港股打新资金'};
const hk={id:'hk',asset:'股票',quantity:10,platform:'示例券商',platformType:'券商',market:'HK',symbol:'700.HK',name:'公开验收标的'};
const us={...hk,id:'us',market:'US',symbol:'nvda',quantity:2};
const btc={id:'btc',asset:'BTC',quantity:2,platform:'示例钱包',platformType:'钱包'};
const eth={...btc,id:'eth',asset:'ETH',quantity:3};
const stable={...btc,id:'stable',asset:'U',quantity:100};
const holdings=[cash,hk,us,btc,eth,stable];
assert.equal((await call('GET',null,{signed:false})).status,401);
assert.equal((await call('PUT',{holdings},{origin:'https://different.test'})).status,403);
assert.equal((await call()).version,null);
assert.throws(()=>normalizeHoldings([btc,{...btc,id:'duplicate'}]),/重复/);
assert.equal(valueHoldings(holdings).missing,6);
const saved=await call('PUT',{holdings,expectedVersion:null});
assert.equal(saved.verified,true);
assert.equal(saved.holdings[1].symbol,'0700');
assert.equal(saved.holdings[2].symbol,'NVDA');
assert.equal(saved.holdings[0].owner,'本人','legacy rows keep their existing scope');
assert.throws(()=>normalizeHoldings([{...btc,owner:'老谢'}]),/格式不正确/);
const split=normalizeHoldings([cash,{...cash,id:'cash-other',quantity:280,owner:'老谢'},
 {...stable,id:'stable-other',quantity:30,owner:'老谢'},stable]);
const splitValue=valueHoldings(split,{U:{price:1}},{USD:{rate:7},HKD:{rate:1}});
assert.equal(splitValue.total,1480);
assert.equal(splitValue.rows.filter(row=>row.owner==='老谢').reduce((sum,row)=>sum+row.value,0),490);
assert.equal(splitValue.groups['港币'].value,780);
assert.equal(splitValue.groups.U.value,700);
assert.equal(splitValue.distribution.length,2);
assert.equal(splitValue.distribution.find(row=>row.name===cash.platform).value,780);
assert(splitValue.rows.filter(row=>row.owner==='老谢').every(row=>row.includedInBalance&&row.share===null));
const unpricedSubset=valueHoldings([cash,{...stable,owner:'老谢'}],{},{HKD:{rate:1}});
assert.equal(unpricedSubset.total,780,'unpriced memo must not hide a fully priced balance');
assert.equal(unpricedSubset.rows[1].value,null);

assert.equal((await call('PUT',{holdings:[{...btc,owner:'老谢'}],expectedVersion:saved.version})).status,400);

assert.equal((await call('PUT',{holdings:[],expectedVersion:null})).status,409);
assert.deepEqual((await call()).holdings,saved.holdings);
let result=await call('POST',{action:'quotes'});
assert.equal(result.status,200);
assert.equal(result.market.quotes.U.price,.98);
assert(requested.every(url=>!url.href.includes(encodeURIComponent('示例券商'))));
assert.equal(requested.length,6);
const valuation=valueHoldings(saved.holdings,result.market.quotes,result.market.rates);
assert.equal(valuation.missing,0);
assert.equal(valuation.distribution.length,2);
assert.equal(valuation.distribution.find(row=>row.name==='示例钱包').value,1071);
assert.equal(valuation.groups['港币'].value,700);
assert(Math.abs(valuation.distribution.reduce((sum,row)=>sum+row.share,0)-1)<1e-9);
let market=result.market;
for(const entry of [...Object.values(market.quotes),...Object.values(market.rates)])entry.checkedAt='2000-01-01T00:00:00Z';
sql.prepare('UPDATE reed_portfolio_state SET payload=? WHERE id=?').run(JSON.stringify(market),'market');
fail=true;
result=await call('POST',{action:'quotes'});
assert.equal(result.market.quotes.BTC.price,20);
assert.equal(result.market.quotes.BTC.at,'2020-05-01T12:00:00.000Z');
assert(result.market.issues.BTC);
const last=previousMonth(monthInChina()),older=previousMonth(last);
let history=await call('POST',{action:'import',rows:[{month:last,total:2000},{month:older,total:700,holdings:[{...cash,rate:7/7.8}]}]});
assert.equal(history.verified,true);
assert.equal(history.snapshots[0].rows[0].quantity,780);
assert.equal((await call('POST',{action:'import',rows:[{month:last,total:99},{month:previousMonth(older),total:77}]})).status,409);
assert.equal((await call()).snapshots.length,2);
assert.equal(netReturn({total:900,principal:null},{total:800}),null);
assert.equal(netReturn({total:900,principal:0},{total:800}),100);
const snapshot=await call('POST',{action:'snapshot',expectedVersion:saved.version,principal:0});
assert.equal(snapshot.verified,true);
assert.equal(snapshot.snapshot.total,valuation.total);
assert.equal(snapshot.snapshot.principal,0);
assert.equal(snapshot.snapshot.distribution.length,2);
assert.equal((await call('POST',{action:'snapshot',expectedVersion:saved.version,principal:500})).status,409);
const revised=await call('PUT',{holdings:[],expectedVersion:saved.version});
assert.equal(revised.verified,true);
assert.deepEqual((await call()).snapshots.at(-1),snapshot.snapshot);
const bare=await call('PUT',{holdings:[hk,us],manual:{quotes:{'HK:0700':88,'US:NVDA':13},rates:{USD:7,HKD:.9}},expectedVersion:revised.version});
assert.equal(bare.verified,true);
assert.equal(bare.manual.quotes['HK:0700'].source,'手动录入');
let manualPage=await call();
let manualMarket=withManualMarket(manualPage.market,manualPage.manual);
assert.equal(valueHoldings(manualPage.holdings,manualMarket.quotes,manualMarket.rates).total,974);
const newer=withManualMarket({quotes:{'HK:0700':{price:90,at:'2099-01-01'}}},manualPage.manual);
assert.equal(newer.quotes['HK:0700'].price,90);
assert.equal((await call('PUT',{holdings:[hk,us],manual:{quotes:{'HK:0700':0}},expectedVersion:bare.version})).status,400);
const cleared=await call('PUT',{holdings:[hk,us],manual:{quotes:{'HK:0700':null}},expectedVersion:bare.version});
assert.equal(cleared.verified,true);
assert(!cleared.manual.quotes['HK:0700']);
assert.equal(cleared.manual.quotes['US:NVDA'].price,13);
assert.deepEqual((await call()).snapshots.at(-1),snapshot.snapshot);

const tables=sql.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map(row=>row.name);
assert.deepEqual(tables,['reed_portfolio_months','reed_portfolio_state']);
console.log('仓位接口：身份和来源校验、持仓版本保护、价格失败保留、同平台合并、历史导入与快照不可覆盖：通过');
