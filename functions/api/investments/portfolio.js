import { reply, validSession } from '../../../lib/owner-auth.js';
import { amount, categories, markets, monthInChina, normalizeHoldings, positive, quoteCurrency, quoteKey, validMonth, valueHoldings, withManualMarket } from '../../../static/system/portfolio-model.js';

const json = JSON.stringify;
const now = () => new Date().toISOString();
const quotesTTL = 15*60*1000;
const ratesTTL = 6*60*60*1000;
const cryptoPairs = { BTC:'BTC-USD', ETH:'ETH-USD', U:'USDT-USD' };
const krakenPairs = { BTC:'XBTUSD', ETH:'ETHUSD', U:'USDTUSD' };
const emptyMarket = () => ({quotes:{},rates:{},issues:{}});
const currentState = row => Array.isArray(row?.data)?{holdings:row.data,manual:{}}:row?.data??{holdings:[],manual:{}};
class BadRequest extends Error {}

async function database(env) {
 if (!env.PRIVATE_DB) throw Error('私人数据库还未接通');
 const db = typeof env.PRIVATE_DB.withSession === 'function' ? env.PRIVATE_DB.withSession('first-primary') : env.PRIVATE_DB;
 await db.batch([
  db.prepare('CREATE TABLE IF NOT EXISTS reed_portfolio_state (id TEXT PRIMARY KEY,payload TEXT NOT NULL,version TEXT NOT NULL)'),
  db.prepare('CREATE TABLE IF NOT EXISTS reed_portfolio_months (month TEXT PRIMARY KEY,payload TEXT NOT NULL)')
 ]);
 return db;
}
async function stateRow(db, key) {
 const row = await db.prepare('SELECT payload,version FROM reed_portfolio_state WHERE id=?').bind(key).first();
 return row ? {...row,data:JSON.parse(row.payload)} : null;
}
async function monthly(db) {
 const result = await db.prepare('SELECT payload FROM reed_portfolio_months ORDER BY month').all();
 return result.results.map(row=>JSON.parse(row.payload));
}
async function fetchJson(url) {
 const response = await fetch(url,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(6500)});
 if (!response.ok) throw Error('行情服务暂不可用');
 return response.json();
}
function localMarketTime(date,timeZone) {
 return new Intl.DateTimeFormat('sv-SE',{timeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(date);
}
async function stockQuote(row, env) {
 if (!env.PORTFOLIO_TWELVE_DATA_KEY) throw Error('股票行情密钥尚未配置');
 const market = markets[row.market], current=new Date();
 const url=new URL('https://api.twelvedata.com/time_series');
 url.search=new URLSearchParams({symbol:row.symbol,interval:'1day',outputsize:'7',apikey:env.PORTFOLIO_TWELVE_DATA_KEY,
  ...(row.market==='HK'?{mic_code:'XHKG'}:{country:'United States'})});
 const data=await fetchJson(url);
 if (data.status==='error') throw Error(data.code===401||data.code===403?'股票行情权限不足':'股票收盘价暂不可用');
 if (data.meta?.currency!==market.currency) throw Error('股票报价币种未匹配');
 const [date,time]=localMarketTime(current,market.timeZone).split(' ');
 const bar=data.values?.find(item=>/^\d{4}-\d{2}-\d{2}$/.test(item.datetime)&&
  (item.datetime<date||item.datetime===date&&time>='16:30')&&positive(Number(item.close)));
 if (!bar) throw Error('没有完整交易日的有效收盘价');
 return {price:Number(bar.close),at:bar.datetime,checkedAt:now(),source:'Twelve Data'};
}
async function cryptoQuote(key) {
 try{
  const data=await fetchJson('https://api.kraken.com/0/public/Trades?pair='+krakenPairs[key]+'&count=1');
  const entries=Object.entries(data.result??{}).find(([name,trades])=>name!=='last'&&Array.isArray(trades));
  const latest=entries?.[1].at(-1),price=Number(latest?.[0]),timestamp=Number(latest?.[2])*1000;
  if(data.error?.length||!positive(price)||!positive(timestamp))throw Error('Kraken 报价或时间无效');
  return {price,at:new Date(timestamp).toISOString(),checkedAt:now(),source:'Kraken'};
 }catch{
  const data=await fetchJson('https://api.exchange.coinbase.com/products/'+cryptoPairs[key]+'/ticker');
  if (!positive(Number(data.price))||!Number.isFinite(Date.parse(data.time))) throw Error('币价或时间无效');
  return {price:Number(data.price),at:data.time,checkedAt:now(),source:'Coinbase Exchange'};
 }
}
async function rateQuotes() {
 const data=await fetchJson('https://api.frankfurter.dev/v1/latest?base=USD&symbols=CNY,HKD');
 if(data.base!=='USD'||!/^\d{4}-\d{2}-\d{2}$/.test(data.date)||!positive(data.rates?.CNY)||!positive(data.rates?.HKD))throw Error('汇率或日期无效');
 const common={at:data.date,checkedAt:now(),source:'Frankfurter'};
 return {USD:{...common,rate:data.rates.CNY},HKD:{...common,rate:data.rates.CNY/data.rates.HKD}};
}
function fresh(record, ttl) { return Date.now()-Date.parse(record?.checkedAt)<ttl; }
async function refreshMarket(db, env, holdings) {
 const saved=await stateRow(db,'market');
 const last=saved?.data??emptyMarket(),quotes={...last.quotes},rates={...last.rates},issues={...last.issues};
 const needed=new Map(holdings.filter(row=>row.asset!=='港币'&&row.quantity>0).map(row=>[quoteKey(row),row]));
 const requests=[];
 for(const [key,row] of needed){
  if(fresh(quotes[key],quotesTTL)&&!issues[key])continue;
  requests.push(async()=>{
   try {
    const quote=await (row.asset==='股票'?stockQuote(row,env):cryptoQuote(key));
    if(!quotes[key]||Date.parse(quote.at)>=Date.parse(quotes[key].at))quotes[key]=quote;
    delete issues[key];
   }catch(error){issues[key]=error.message||'报价暂不可用';}
  });
 }
 if(holdings.some(row=>row.quantity>0&&quoteCurrency(row)!=='CNY')&&(!fresh(rates.USD,ratesTTL)||issues.fx)){
  requests.push(async()=>{
   try{
    const current=await rateQuotes();
    if(!rates.USD||current.USD.at>=rates.USD.at)Object.assign(rates,current);
    delete issues.fx;
   }catch{issues.fx='汇率暂不可用';}
  });
 }
 if(!requests.length)return last;
 for(let i=0;i<requests.length;i+=6)await Promise.all(requests.slice(i,i+6).map(job=>job()));
 const next={quotes,rates,issues};
 // Keep every previously read quote when another tab refreshes at the same time.
 const recent=await stateRow(db,'market');
 const merged=recent?.data??emptyMarket();
 for(const [key,quote] of Object.entries(next.quotes))if(!merged.quotes[key]||Date.parse(quote.at)>=Date.parse(merged.quotes[key].at))merged.quotes[key]=quote;
 for(const [key,rate] of Object.entries(next.rates))if(!merged.rates[key]||rate.at>=merged.rates[key].at)merged.rates[key]=rate;
 for(const key of [...needed.keys(),'fx']){
  if(Object.hasOwn(next.issues,key))merged.issues[key]=next.issues[key];else delete merged.issues[key];
 }
 const version=now();
 if(recent){
  const result=await db.prepare('UPDATE reed_portfolio_state SET payload=?,version=? WHERE id=? AND version=?').bind(json(merged),version,'market',recent.version).run();
  if(!result.meta.changes)return (await stateRow(db,'market'))?.data??last;
 }else{
  const result=await db.prepare('INSERT OR IGNORE INTO reed_portfolio_state (id,payload,version) VALUES (?,?,?)').bind('market',json(merged),version).run();
  if(!result.meta.changes)return (await stateRow(db,'market'))?.data??last;
 }
 return merged;
}
function validateDraft(rows) {
 try{return normalizeHoldings(rows)}catch(error){throw new BadRequest(error.message);}
}
function validatePrincipal(value) {
 if(value===null||value===undefined)return null;
 if(!amount(value))throw new BadRequest('净新增本金应为人民币金额，可为负数或 0');
 return value;
}
function importedDetail(month,source){
 const holdings=validateDraft(source);
 const quotes={},rates={};
 const at=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))?value:null;
 for(const [i,row] of holdings.entries()){
  if(!row.quantity)continue;
  const raw=source[i],key=quoteKey(row),unit=quoteCurrency(row);
  if(row.asset!=='港币'){
   if(!positive(raw.price)||quotes[key]&&quotes[key].price!==raw.price)throw new BadRequest(month+' 的历史报价缺失或同一标的价格不一致');
   quotes[key]={price:raw.price,at:at(raw.quoteAt),source:'历史导入'};
  }
  if(unit!=='CNY'){
   if(!positive(raw.rate)||rates[unit]&&rates[unit].rate!==raw.rate)throw new BadRequest(month+' 的历史汇率缺失或同一币种汇率不一致');
   rates[unit]={rate:raw.rate,at:at(raw.rateAt),source:'历史导入'};
  }
 }
 return valueHoldings(holdings,quotes,rates);
}
function normalizeImport(row){
 const month=row?.month;
 if(!validMonth(month)||month>=monthInChina())throw new BadRequest('历史月份应早于本月，格式为 YYYY-MM');
 if(!amount(row.total)||row.total<0)throw new BadRequest(month+' 的总资产金额不正确');
 if(row.holdings!==undefined){
  const detail=importedDetail(month,row.holdings);
  if(detail.missing||!amount(detail.total)||Math.abs(detail.total-row.total)>0.05)throw new BadRequest(month+' 的持仓明细与总资产不一致');
  return {month,...detail,principal:validatePrincipal(row.principal),imported:true,capturedAt:null};
 }
 if(row.groups!=null&&(typeof row.groups!=='object'||Array.isArray(row.groups)||Object.keys(row.groups).some(key=>!categories.includes(key))))throw new BadRequest(month+' 的分类格式不正确');
 const groups={};
 for(const asset of categories)if(row.groups?.[asset]!=null){
  const value=row.groups[asset];
  if(!amount(value)||value<0)throw new BadRequest(month+' 的分类金额不正确');
  groups[asset]={value,share:row.total>0?value/row.total:null};
 }
 const groupSum=Object.values(groups).reduce((sum,item)=>sum+item.value,0);
 if(groupSum>row.total+0.05||Object.keys(groups).length===categories.length&&Math.abs(groupSum-row.total)>0.05)throw new BadRequest(month+' 的分类金额与总资产不一致');
 return {month,total:row.total,principal:validatePrincipal(row.principal),groups,rows:null,distribution:null,imported:true,capturedAt:null};
}
const conflict=message=>reply({error:message,conflict:true},409);
async function readBody(request){
 const raw=await request.text();
 if(raw.length>350000)throw new BadRequest('内容过多，请分批录入');
 try{return JSON.parse(raw)}catch{throw new BadRequest('请求格式不正确');}
}
function validateManual(input,previous,holdings){
 const priceKeys=[...new Set(holdings.filter(row=>row.asset!=='港币').map(quoteKey))];
 const rateKeys=[...new Set(holdings.map(quoteCurrency).filter(unit=>unit!=='CNY'))];
 if(input!==undefined&&(!input||typeof input!=='object'||Array.isArray(input)))throw new BadRequest('手填行情格式不正确');
 const read=(group,keys,field)=>{
  const provided=input?.[group];
  if(provided!==undefined&&(!provided||typeof provided!=='object'||Array.isArray(provided)))throw new BadRequest('手填行情格式不正确');
  const output={};
  for(const key of keys){
   const original=previous?.[group]?.[key];
   const value=provided&&Object.hasOwn(provided,key)?provided[key]:original?.[field];
   if(value==null)continue;
   if(!amount(value)||!positive(value))throw new BadRequest(key+' 的手填行情必须为大于 0 的数字');
   output[key]=original?.[field]===value?original:{[field]:value,at:now(),source:'手动录入'};
  }
  return output;
 };
 return {quotes:read('quotes',priceKeys,'price'),rates:read('rates',rateKeys,'rate')};
}
async function loadPage(db) {
 const [current,market,snapshots]=await Promise.all([stateRow(db,'holdings'),stateRow(db,'market'),monthly(db)]);
 return {...currentState(current),version:current?.version??null,market:market?.data??emptyMarket(),snapshots};
}
export async function onRequest({request,env}){
 try{
  if(!await validSession(request,env))return reply({error:'请先登录私人网站'},401);
  const url=new URL(request.url);
  if(request.method!=='GET'&&request.headers.get('Origin')!==url.origin)return reply({error:'不允许跨站请求'},403);
  if(!['GET','POST','PUT'].includes(request.method))return reply({error:'请求方法不支持'},405);
  const db=await database(env);
  if(request.method==='GET')return reply(await loadPage(db));
  const body=await readBody(request);
  if(!body||typeof body!=='object')throw new BadRequest('请求格式不正确');
  if(request.method==='PUT'){
   const holdings=validateDraft(body.holdings),previous=await stateRow(db,'holdings');
   if(body.expectedVersion!==(previous?.version??null))return conflict('另一页面更新了持仓。当前输入已保留，请核对后重试。');
   const manual=validateManual(body.manual,currentState(previous).manual,holdings);
   const payload=json({holdings,manual}),version=new Date(Math.max(Date.now(),(Date.parse(previous?.version)||0)+1)).toISOString();
   const result=previous
    ?await db.prepare('UPDATE reed_portfolio_state SET payload=?,version=? WHERE id=? AND version=?').bind(payload,version,'holdings',previous.version).run()
    :await db.prepare('INSERT OR IGNORE INTO reed_portfolio_state (id,payload,version) VALUES (?,?,?)').bind('holdings',payload,version).run();
   if(!result.meta.changes)return conflict('持仓版本发生变动，请核对后重试。');
   const check=await stateRow(db,'holdings');
   if(check?.version!==version||check.payload!==payload)return conflict('持仓保存后版本已变化，请重新核对。');
   return reply({holdings,manual,version,verified:true});
  }
  if(body.action==='quotes'){
   const current=await stateRow(db,'holdings');
   const {holdings}=currentState(current);
   return reply({market:await refreshMarket(db,env,holdings)});
  }
  if(body.action==='snapshot'){
   const [current,market]=await Promise.all([stateRow(db,'holdings'),stateRow(db,'market')]);
   if(body.expectedVersion!==(current?.version??null))return conflict('持仓有更新，请重新核对再保存快照。');
   if(!current)throw new BadRequest('请先保存当前持仓，再保存月度快照');
   const {holdings,manual}=currentState(current),effective=withManualMarket(market?.data,manual);
   const valuation=valueHoldings(holdings,effective.quotes,effective.rates);
   if(valuation.missing)throw new BadRequest('部分资产还没有有效报价或汇率，不能保存不完整的月度快照');
   const recordedAt=new Date(),month=monthInChina(recordedAt);
   const snapshot={month,...valuation,principal:validatePrincipal(body.principal),capturedAt:recordedAt.toISOString(),holdingsVersion:current.version};
   const payload=json(snapshot);
   const result=await db.prepare('INSERT OR IGNORE INTO reed_portfolio_months (month,payload) SELECT ?,? WHERE EXISTS(SELECT 1 FROM reed_portfolio_state WHERE id=? AND version=?)').bind(month,payload,'holdings',current.version).run();
   if(!result.meta.changes)return conflict('本月已有快照，或持仓刚被更新。原有快照已保留。');
   const check=await db.prepare('SELECT payload FROM reed_portfolio_months WHERE month=?').bind(month).first();
   if(check?.payload!==payload)throw Error('月度快照保存后未能核实');
   return reply({snapshot,verified:true});
  }
  if(body.action==='import'){
   if(!Array.isArray(body.rows)||!body.rows.length||body.rows.length>100)throw new BadRequest('请提供 1 至 100 个月的历史记录');
   const snapshots=body.rows.map(normalizeImport),months=new Set(snapshots.map(row=>row.month));
   if(months.size!==snapshots.length)throw new BadRequest('导入文件中有重复月份');
   if((await monthly(db)).some(row=>months.has(row.month)))return conflict('文件包含已有的月份。此次未导入，已保存的快照不变。');
   try{await db.batch(snapshots.map(row=>db.prepare('INSERT INTO reed_portfolio_months (month,payload) VALUES (?,?)').bind(row.month,json(row))));}
   catch(error){
    if((await monthly(db)).some(row=>months.has(row.month)))return conflict('部分月份刚由其他页面保存。此次未覆盖已有快照。');
    throw error;
   }
   const check=await monthly(db);
   if(!snapshots.every(row=>check.some(item=>json(item)===json(row))))throw Error('历史快照保存后未能核实');
   return reply({snapshots:check,verified:true});
  }
  throw new BadRequest('操作不支持');
 }catch(error){
  return error instanceof BadRequest?reply({error:error.message},400):reply({error:'仓位数据暂时无法读写，请稍后重试'},503);
 }
}
