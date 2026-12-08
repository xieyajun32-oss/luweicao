import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import path from 'node:path';
import {onRequest} from '../functions/api/investments/btc.js';
const sql=new DatabaseSync(':memory:');
function statement(query){let args=[];return{bind(...a){args=a;return this},async run(){return{meta:{changes:Number(sql.prepare(query).run(...args).changes)}}},async first(){return sql.prepare(query).get(...args)||null},async all(){return{results:sql.prepare(query).all(...args)}}}}
const env={PRIVATE_DB:{prepare:statement,async batch(items){return Promise.all(items.map(x=>x.run()))}}};
async function call(method,body){const request=new Request('https://example.test/api/investments/btc',{method,...(body?{body:JSON.stringify(body)}:{})});const r=await onRequest({env,request});return{status:r.status,...await r.json()}}
const entry={id:'existing-one',date:'2026-11-11',btcPrice:73877,jinjinMultiple:2,executionPrice:73825,amount:400,executed:true,note:'既有交易原件',extraOriginalField:'must remain'};
const oldPlan={entries:[entry],otherOriginalData:{retained:true}};
let r=await call('PUT',{plan:oldPlan,expectedVersion:null});assert.equal(r.verified,true);let version=r.version;assert.deepEqual((await call('GET')).plan,oldPlan);
const plan={...oldPlan,entries:[{...entry,ma200Shares:4}],specialEntries:[{id:'special-one',date:'2026-11-14',btcPrice:65000,condition:'测试条件',strategy:'测试策略',executionPrice:65000,amount:200,executed:true,note:'测试专用'}]};
r=await call('PUT',{plan,expectedVersion:version});assert.equal(r.verified,true);version=r.version;assert.deepEqual((await call('GET')).plan,plan);
assert.equal((await call('PUT',{plan,expectedVersion:null})).status,409);
for(const invalid of [{...plan,specialEntries:{}},{...plan,entries:[{...entry,ma200Shares:-1}]},{...plan,specialEntries:[{...plan.specialEntries[0],condition:12}]},{...plan,specialEntries:[{...plan.specialEntries[0],executed:'true'}]}])assert.equal((await call('PUT',{plan:invalid,expectedVersion:version})).status,400);
assert.deepEqual((await call('GET')).plan,plan,'failed saves preserve all previous records');
console.log('BTC 接口：旧记录兼容、MA200与特殊情况保存回读、原字段保留、输入校验、冲突不覆盖：通过');
const source=await fs.readFile(new URL('../static/system/btc.js',import.meta.url),'utf8');
let release;const bodies=[];
const storage=new Map();
const localStorage={getItem:key=>storage.get(key),setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)};
const ctx=vm.createContext({localStorage,setTimeout,clearTimeout,Date,window:{addEventListener(){}},render(){},document:{getElementById(){return null},querySelectorAll(){return[]}},esc:String,fetch:async(url,init)=>{const body=JSON.parse(init.body);bodies.push(body);if(bodies.length===1)await new Promise(r=>release=r);return{ok:true,json:async()=>({version:'v'+bodies.length,verified:true})}}});
vm.runInContext(source,ctx);vm.runInContext(`btcLoaded=true;btcVersion='v0';btcPlan=${JSON.stringify(oldPlan)}`,ctx);
const saving=vm.runInContext('btcSave()',ctx);vm.runInContext("btcPlan.entries[0].note='后一次编辑';btcPlan.entries[0].ma200Shares=3;btcSave()",ctx);release();await saving;
assert.equal(bodies.length,2);assert.equal(bodies[0].plan.entries[0].note,'既有交易原件');assert.equal(bodies[1].plan.entries[0].note,'后一次编辑');assert.equal(bodies[1].expectedVersion,'v1');assert.equal(bodies[1].plan.entries[0].ma200Shares,3);assert.deepEqual(bodies[1].plan.otherOriginalData,{retained:true});
assert.equal(vm.runInContext('btcTotalShares(btcPlan.entries[0])',ctx),7);
assert.equal(vm.runInContext('btcShares({btcPrice:81000,jinjinMultiple:2})',ctx),2,'user explicitly deferred >80k change');
const stats=JSON.parse(vm.runInContext('JSON.stringify(btcStatistics())',ctx));assert.equal(stats.days,1);assert.equal(stats.shares,7);assert.equal(stats.amount,400);assert.equal(stats.average,73825);assert.equal(stats.quantity,400/73825);vm.runInContext('btcPlan.entries[0].actualBtcQuantity=999',ctx);assert.equal(vm.runInContext('btcStatistics().average',ctx),73825,'estimate from price and amount; do not use deprecated manual quantity');
console.log('BTC 前端：延迟保存连续编辑自动续存、最新版本串行提交、旧字段保留、MA200合计与已执行统计：通过');
vm.runInContext("btcPlan.entries.push({...btcPlan.entries[0],id:'same-day-second',amount:200,executionPrice:50000});btcPlan.entries.push({...btcPlan.entries[0],id:'unexecuted',date:'2026-11-12',executed:false,amount:9999,actualBtcQuantity:1})",ctx);
const sameDay=JSON.parse(vm.runInContext('JSON.stringify(btcStatistics())',ctx));assert.equal(sameDay.days,1);assert.equal(sameDay.shares,14);assert.equal(sameDay.amount,600);assert(Math.abs(sameDay.average-600/(400/73825+200/50000))<1e-8);
console.log('统计口径：同日两笔只计一天、未执行不计入、份数与金额累加、均价使用成交额和成交价自动估算的BTC数量：通过');

vm.runInContext("btcPlan.entries[1].executionPrice=null",ctx);assert.equal(vm.runInContext('btcStatistics().average',ctx),73825,'an incomplete row does not suppress the estimated average from complete fills');vm.runInContext("btcPlan.entries[1].executionPrice=0",ctx);assert.equal(vm.runInContext('btcStatistics().average',ctx),73825,'zero price is excluded from the priced numerator and denominator');

const funded=structuredClone(plan);funded.specialEntries[0].fundingSource='额外资金';const fundedSaved=await call('PUT',{plan:funded,expectedVersion:(await call('GET')).version});assert.equal(fundedSaved.verified,true);assert.deepEqual((await call('GET')).plan,funded);funded.specialEntries[0].fundingSource='unrecognized';assert.equal((await call('PUT',{plan:funded,expectedVersion:fundedSaved.version})).status,400);assert.equal((await call('GET')).plan.specialEntries[0].fundingSource,'额外资金');console.log('资金口径：旧记录无需迁移、额外资金保存回读、错误枚举拒绝且原记录保留：通过');


const version3={...entry,id:'new-v3',strategyVersion:3,btcPrice:46000,jinjinMultiple:5,
 executionStatus:'executed',fundingSource:'定投资金',amount:250,executionPrice:45500};
const mixed={...plan,strategyV3:{schema:3,dcaBudget:90000,dipBudget:18000,shareValue:100,longTermPrice:48000,balancedPrice:36000,dipOrderAmount:4000,dipPrices:[35000,33000,31000,29000],endDate:'2027-05-01'},entries:[plan.entries[0],version3],specialEntries:[
 {...plan.specialEntries[0],date:entry.date,amount:500,fundingSource:'定投资金'},
 {...plan.specialEntries[0],id:'legacy-dip',fundingSource:'额外资金',amount:2000},
 {...plan.specialEntries[0],id:'new-dip',fundingSource:'抄底资金',amount:5000},
 {...plan.specialEntries[0],id:'new-leverage',fundingSource:'杠杆资金',amount:1000},
 {...plan.specialEntries[0],id:'not-executed',executed:false,amount:9000}
]};
const v3Saved=await call('PUT',{plan:mixed,expectedVersion:(await call('GET')).version});
assert.equal(v3Saved.verified,true);
assert.deepEqual((await call('GET')).plan,mixed);
assert.deepEqual((await call('GET')).plan.entries[0],plan.entries[0],'opening version 3 preserves the historical trade');
const mismatch=structuredClone(mixed);
mismatch.entries[1].executionStatus='skipped';
assert.equal((await call('PUT',{plan:mismatch,expectedVersion:v3Saved.version})).status,400);
assert.deepEqual((await call('GET')).plan,mixed);
vm.runInContext(`btcPlan=${JSON.stringify(mixed)}`,ctx);
const evaluate=code=>vm.runInContext(code,ctx);
assert.equal(evaluate('btcV3Tier(48000.01).multiple'),0);
assert.equal(evaluate('btcV3Tier(48000).multiple'),0.5);
assert.equal(evaluate('btcV3Tier(36000).multiple'),0.5);
assert.equal(evaluate('btcV3Tier(35999.99).multiple'),1);
assert.equal(evaluate('btcV3Shares({btcPrice:36000,jinjinMultiple:null})'),null);
assert.equal(evaluate('btcV3Shares(btcPlan.entries[1])'),2.5);
assert.equal(evaluate('btcStatistics().days'),1);
assert.equal(evaluate('btcStatistics().amount'),650);
assert.equal(evaluate('btcStatistics().shares'),10.5);
assert.equal(evaluate('btcInvestmentTotals().all.amount'),9150);
assert.equal(evaluate('btcInvestmentTotals().dca.amount'),1150);
assert.equal(evaluate('btcInvestmentTotals().dip.amount'),7000);
assert.equal(evaluate('btcInvestmentTotals().position'),8150/108000*100);
assert.equal(evaluate('btcTradingDays(btcExecuted(btcPlan.specialEntries))'),2);
assert.match(evaluate("btcActiveTab='log';btcPanel()"),/<summary>历史执行记录<\/summary>/);
assert.match(evaluate('btcPanel()'),/btc-buy-total">250<\/td>/);
assert.match(evaluate("btcActiveTab='plan';btcPanel()"),/<summary>历史策略<\/summary>/);
assert.match(evaluate('btcPanel()'),/35,000／33,000／31,000／29,000/);
assert.match(evaluate('btcV3Status(btcPlan.entries[1])'),/type="checkbox" checked/);
assert.match(evaluate('btcV3Status({...btcPlan.entries[1],executionStatus:"skipped"})'),/data-skipped/);
const writesBeforeFailure=bodies.length;
ctx.localStorage.setItem=()=>{throw Error('simulated quota failure')};
await evaluate('btcSave()');
assert.equal(bodies.length,writesBeforeFailure,'no PUT if the local backup cannot be saved');
console.log('第三版：原记录保留、价格边界、分数和金额、状态校验、三类资金与往期合计、备份失败停止写入：通过');
