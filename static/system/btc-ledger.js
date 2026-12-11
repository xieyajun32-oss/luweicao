const destinations=['定投资金','抄底资金','转出BTC投资计划'];
const fundingOf=row=>row.fundingSource==='额外资金'||row.fundingSource==='抄底资金'?'抄底资金':row.fundingSource==='杠杆资金'?'杠杆资金':'定投资金';
const positive=n=>typeof n==='number'&&Number.isFinite(n)&&n>0;
const number=value=>value===null||value===''||value===undefined?null:Number(value);
const cents=value=>Math.round(value*100);
const epsilon=1e-10;
const validTime=value=>typeof value==='string'&&/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(value);

const validId=value=>typeof value==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(value);
function validSale(row){
 const optionalAmount=value=>value==null||value===''||typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=1000000000;
 return row&&validId(row.id)&&typeof row.date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(row.date)&&!Number.isNaN(Date.parse(row.date))&&
  new Date(row.date).toISOString().slice(0,10)===row.date&&(!row.time||validTime(row.time))&&typeof row.executed==='boolean'&&
  (row.deleted===undefined||typeof row.deleted==='boolean')&&['btcPrice','executionPrice','amount','actualQuantity'].every(key=>optionalAmount(row[key]))&&
  ['note','condition','strategy'].every(key=>typeof (row[key]??'')==='string'&&(row[key]??'').length<=500)&&
  Array.isArray(row.allocations)&&row.allocations.length>0&&row.allocations.length<=20&&
  new Set(row.allocations.map(part=>part?.id)).size===row.allocations.length&&
  row.allocations.every(part=>part&&validId(part.id)&&destinations.includes(part.destination)&&optionalAmount(part.amount));
}

function saleDetails(row){
 if(!row||row.deleted||!positive(number(row.amount))||!positive(number(row.executionPrice))||!Array.isArray(row.allocations)||!row.allocations.length)return null;
 const amount=number(row.amount),price=number(row.executionPrice),override=number(row.actualQuantity);
 const quantity=override??amount/price;
 if(!positive(quantity))return null;
 if(row.allocations.some(part=>!part||!destinations.includes(part.destination)||!positive(number(part.amount))))return null;
 if(row.allocations.reduce((sum,part)=>sum+cents(number(part.amount)),0)!==cents(amount))return null;
 return {amount,quantity,allocations:row.allocations};
}
function bought(row){
 const amount=number(row.amount),price=number(row.executionPrice),fee=number(row.buyFeeUSD);
 const expense=positive(amount)&&(fee===null||fee>=0&&Number.isFinite(fee))?amount+(fee??0):null;
 // receivedBtcQuantity denotes a verified deposited amount. Older manual estimates are left untouched.
 const actual=number(row.receivedBtcQuantity);
 const quantity=positive(actual)?actual:positive(amount)&&positive(price)?amount/price:null;
 return {expense,quantity};
}
function position(plan){
 const buyRows=[...(plan?.entries||[]),...(plan?.specialEntries||[])].filter(row=>row.executed&&fundingOf(row)!=='杠杆资金');
 const sales=(plan?.sellEntries||[]).filter(row=>row.executed&&!row.deleted).flatMap(row=>{
  const trade=saleDetails(row);
  return trade?[{...trade,row}]:[];
 });
 const events=[
  ...buyRows.map((row,i)=>({row,i,type:'buy',detail:bought(row)})),
  ...sales.map(({row,...detail},i)=>({row,i,type:'sell',detail}))
 ];
 const clock=event=>validTime(event.row.time)?event.row.time.padEnd(8,':00'):event.type==='buy'?'00:00:00':'23:59:59';
 events.sort((a,b)=>a.row.date.localeCompare(b.row.date)||clock(a).localeCompare(clock(b))||
  (a.type===b.type?a.i-b.i:a.type==='buy'?-1:1));
 const spent={'定投资金':0,'抄底资金':0},inflows=Object.fromEntries(destinations.map(key=>[key,0]));
 const spentUnknown=new Set(),oversells=[];
 let units=0,cost=0,realized=0,buyTotal=0,sellTotal=0,soldUnits=0,unknownUnits=false,unknownCost=false,unknownRealized=false;
 for(const {row,type,detail} of events){
  if(type==='buy'){
   const funding=fundingOf(row);
   if(detail.expense===null){spentUnknown.add(funding);unknownCost=true;}
   else{buyTotal+=detail.expense;spent[funding]+=detail.expense;if(!unknownCost)cost+=detail.expense;}
   if(detail.quantity===null){unknownUnits=true;unknownCost=true;}
   else units+=detail.quantity;
   continue;
  }
  const {amount,quantity,allocations}=detail;
  sellTotal+=amount;soldUnits+=quantity;
  for(const allocation of allocations)inflows[allocation.destination]+=number(allocation.amount);
  if(quantity-units>epsilon){oversells.push({id:row.id,date:row.date,unknown:unknownUnits});unknownCost=true;}
  if(unknownCost||unknownUnits)unknownRealized=true;
  else{
   const removed=units>0?cost*(quantity/units):0;
   realized+=amount-removed;cost-=removed;
  }
  units-=quantity;
  if(Math.abs(units)<=epsilon){units=0;if(!unknownCost)cost=0;}
 }
 const net=buyTotal-sellTotal;
 const quantity=unknownUnits||oversells.length?null:units;
 const config=plan?.strategyV3;
 const pool=(key,budget)=>positive(budget)?budget-spent[key]+inflows[key]:null;
 const dcaLeft=pool('定投资金',config?.dcaBudget),dipLeft=pool('抄底资金',config?.dipBudget);
 const budget=config?.dcaBudget+config?.dipBudget;
 return {
  net,quantity,netAverage:quantity>0&&!spentUnknown.size?net/quantity:null,
  netRatio:positive(budget)?net/budget:null,
  buyTotal,sellTotal,soldUnits,
  sellDays:new Set(sales.map(({row})=>row.date)).size,sellAverage:soldUnits>0?sellTotal/soldUnits:null,
  cost:unknownCost||unknownUnits?null:cost,costAverage:quantity>0&&!unknownCost?cost/quantity:null,
  realized:unknownRealized?null:realized,dcaLeft,dipLeft,
  sharesLeft:dcaLeft!==null&&positive(config?.shareValue)?dcaLeft/config.shareValue:null,
  dipRatio:dipLeft!==null&&positive(config?.dipBudget)?dipLeft/config.dipBudget:null,
  transferred:inflows['转出BTC投资计划'],oversells,unknownUnits,unknownCost,missingBuyAmounts:spentUnknown.size>0,
  missingDcaAmounts:spentUnknown.has('定投资金'),missingDipAmounts:spentUnknown.has('抄底资金')
 };
}

export {destinations,saleDetails,position,validTime,validSale};
if(typeof window!=='undefined'){
 window.btcLedger={destinations,saleDetails,position,validTime,validSale};
 if(typeof render==='function')render();
}
