import assert from 'node:assert/strict';
import {position,saleDetails,validSale} from '../static/system/btc-ledger.js';

const buy=(id,date,amount,executionPrice,extra={})=>({id,date,amount,executionPrice,executed:true,...extra});
const sale=(id,date,amount,executionPrice,extra={})=>({
 id,date,amount,executionPrice,executed:true,allocations:[{id:'part-'+id,destination:'转出BTC投资计划',amount}],...extra
});
const sameDay='2026-01-01',later='2026-01-02';
const config={dcaBudget:1000,dipBudget:1000,shareValue:100};
const entries=[buy('first',sameDay,100,100),buy('leverage',sameDay,700,100,{fundingSource:'杠杆资金'})];
const specialEntries=[buy('second',sameDay,300,300,{fundingSource:'额外资金'})];
const trade=sale('linked',sameDay,500,200,{
 actualQuantity:1.25,allocations:[{id:'dca',destination:'定投资金',amount:100},{id:'dip',destination:'抄底资金',amount:150},{id:'out',destination:'转出BTC投资计划',amount:250}]
});
assert(validSale(trade));
assert.equal(saleDetails(trade).quantity,1.25);
const saved={strategyV3:config,entries,specialEntries,sellEntries:[trade]};
const t=position(saved);
assert.deepEqual([t.buyTotal,t.sellTotal,t.net,t.quantity,t.cost,t.costAverage,t.realized],[400,500,-100,.75,150,200,250]);
assert.deepEqual([t.netRatio,t.dcaLeft,t.sharesLeft,t.dipLeft,t.dipRatio,t.transferred],[-.05,1000,10,850,.85,250]);
assert.equal(t.netAverage,-100/.75);
assert.equal(t.sellDays,1);
const losing=sale('loss',later,25,50);
const loss=position({...saved,sellEntries:[trade,losing]});
assert.deepEqual([loss.sellTotal,loss.quantity,loss.costAverage,loss.realized],[525,.25,200,175]);
const flat=position({...saved,sellEntries:[trade,losing,sale('flat',later,25,100)]});
assert.deepEqual([flat.quantity,flat.net,flat.netAverage,flat.cost,flat.sellDays],[0,-150,null,0,2]);
const badTime=position({...saved,entries:[{...entries[0],time:'15:00'}],sellEntries:[{...trade,time:'10:00'}]});
assert.equal(badTime.oversells.length,1);
assert.equal(position({...saved,sellEntries:[{...trade,time:'10:00'}]}).oversells.length,0);
assert.equal(saleDetails({...trade,allocations:[{...trade.allocations[0],amount:499}]}),null);
assert.equal(position({...saved,sellEntries:[{...trade,executed:false},{...trade,deleted:true}]}).sellTotal,0);
assert(validSale({...trade,date:'2026-02-28'}));
assert(!validSale({...trade,date:'2026-02-30'}));
const historical=position({entries:[buy('unknown',sameDay,100,null)]});
assert.deepEqual([historical.net,historical.quantity,historical.cost],[100,null,null]);
const partial=position({strategyV3:config,entries:[buy('missing-amount',sameDay,null,100),buy('known-amount',sameDay,100,100)]});
assert.deepEqual([partial.net,partial.dcaLeft,partial.netAverage,partial.quantity,partial.missingBuyAmounts],[100,900,null,null,true]);
const actual=position({entries:[buy('verified',sameDay,100,100,{receivedBtcQuantity:.9,buyFeeUSD:2}),buy('old',sameDay,100,100,{actualBtcQuantity:.1})]});
assert.deepEqual([actual.net,actual.quantity,actual.cost],[202,1.9,202]);
console.log('BTC现货卖出：日期排序、拆分、负净投入、加权均价、亏损/盈利、清仓和历史缺项通过。');
