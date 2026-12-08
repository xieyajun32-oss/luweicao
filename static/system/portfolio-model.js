export const categories = ['BTC', 'ETH', '股票', '港币', 'U'];
export const platforms = ['交易所', '钱包', '券商', '银行'];
export const ownership = ['本人','老谢'];
export const canAssignOwner = asset => asset==='U'||asset==='港币';
export const markets = { HK: { currency: 'HKD', timeZone: 'Asia/Hong_Kong' }, US: { currency: 'USD', timeZone: 'America/New_York' } };
const currency = { BTC: 'USD', ETH: 'USD', '港币': 'HKD', U: 'USD' };
const safeText = value => typeof value === 'string' ? value.normalize('NFKC').trim().replace(/\s+/g, ' ') : '';
export const positive = value => typeof value === 'number' && Number.isFinite(value) && value > 0;
export const amount = value => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 1e14;
export const validMonth = value => typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
export const monthInChina = (date = new Date()) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit' }).format(date);
export function previousMonth(month) {
 const date = new Date(month + '-01T00:00:00Z');
 date.setUTCMonth(date.getUTCMonth() - 1);
 return date.toISOString().slice(0, 7);
}
export function normalizeHoldings(rows) {
 if (!Array.isArray(rows) || rows.length > 300) throw Error('持仓明细格式不正确或超过 300 条');
 const ids = new Set(), entries = new Set();
 return rows.map((row, index) => {
  const invalid = () => { throw Error('第 ' + (index + 1) + ' 条持仓资料不完整或格式不正确'); };
  if (!row || !categories.includes(row.asset) || !platforms.includes(row.platformType) ||
   !/^[a-zA-Z0-9_-]{1,80}$/.test(row.id ?? '') || ids.has(row.id) ||
   !amount(row.quantity) || row.quantity < 0) invalid();
  ids.add(row.id);
  const { id, asset, quantity, platformType } = row;
  const owner=row.owner??ownership[0];
  if(!ownership.includes(owner)||owner!==ownership[0]&&!canAssignOwner(asset))invalid();
  const platform = safeText(row.platform);
  if (!platform || platform.length > 60) invalid();
  if (asset === '股票' && platformType !== '券商') invalid();
  if (['BTC','ETH','U'].includes(asset) && !['交易所','钱包'].includes(platformType)) invalid();
  const market = asset === '股票' ? row.market : '';
  const rawSymbol = safeText(row.symbol).toUpperCase().replace(/\.HK$/, '');
  const symbol = market === 'HK' ? rawSymbol.padStart(4,'0') : market === 'US' ? rawSymbol : '';
  const name = asset === '股票' ? safeText(row.name) : '';
  if (asset === '股票' && (!Object.hasOwn(markets,market) || !name || name.length > 80 ||
   (market === 'HK' ? !/^\d{4,5}$/.test(symbol) || !Number(symbol) : !/^[A-Z][A-Z0-9.-]{0,11}$/.test(symbol)))) invalid();
  const cashKind = asset === '港币' ? row.cashKind : '';
  if (asset === '港币' && !['港股打新资金', '其他港币现金'].includes(cashKind)) invalid();
  const duplicateKey = [asset, market, symbol, cashKind, platform.toLowerCase(), owner].join('|');
  if (entries.has(duplicateKey)) throw Error('第 ' + (index+1) + ' 条持仓与前面的资产、平台和归属重复，请合并数量');
  entries.add(duplicateKey);
  return { id,asset,quantity,platform,platformType,market,symbol,name,cashKind,owner };
 });
}
export const quoteKey = row => row.asset === '股票' ? row.market + ':' + row.symbol : row.asset;
export const quoteCurrency = row => row.asset === '股票' ? markets[row.market].currency : currency[row.asset];
export function valueHoldings(holdings, quotes = {}, rates = {}) {
 const groups = Object.fromEntries(categories.map(asset => [asset,{value:0,missing:0}]));
 const byPlatform = new Map();
 let subtotal = 0, missing = 0;
 const rows = holdings.map(row => {
  const unit = quoteCurrency(row);
  const quote = row.asset === '港币' ? {price:1,at:null} : quotes[quoteKey(row)];
  const fx = unit === 'CNY' ? {rate:1,at:null} : rates[unit];
  const value = row.quantity === 0 ? 0 : positive(quote?.price) && positive(fx?.rate) ? row.quantity*quote.price*fx.rate : null;
  if(row.owner===ownership[1]&&canAssignOwner(row.asset)){
   return {...row,unit,quote:quote??null,fx:fx??null,value,includedInBalance:true};
  }
  const group = groups[row.asset], key = row.platform.toLowerCase();
  if (!byPlatform.has(key)) byPlatform.set(key,{name:row.platform,value:0,missing:0});
  const place = byPlatform.get(key);
  if (value === null) { missing++; group.missing++; place.missing++; }
  else { subtotal+=value; group.value+=value; place.value+=value; }
  return {...row,unit,quote:quote??null,fx:fx??null,value};
 });
 const total = missing ? null : subtotal;
 const ratio = value => total > 0 && value !== null ? value/total : null;
 for (const item of Object.values(groups)) item.share=ratio(item.value);
 const distribution = [...byPlatform.values()].map(item=>({...item,share:ratio(item.value)})).sort((a,b)=>b.value-a.value);
 return {total,subtotal,missing,groups,distribution,rows:rows.map(row=>({...row,share:row.includedInBalance?null:ratio(row.value)}))};
}
export const monthChange = (total, past) => amount(total) && amount(past) ?
 { change: total-past, share: past>0?(total-past)/past:null } : {change:null,share:null};
export const netReturn = (current, previous) => amount(current?.principal) && amount(current?.total) && amount(previous?.total) ?
 current.total-previous.total-current.principal : null;

export function withManualMarket(market, manual) {
 const newest = (automatic, entered) => {
  const merged={...automatic};
  for(const [key,value] of Object.entries(entered||{})){
   if(!merged[key]||Date.parse(value.at)>Date.parse(merged[key].at))merged[key]=value;
  }
  return merged;
 };
 return {...market,quotes:newest(market?.quotes,manual?.quotes),rates:newest(market?.rates,manual?.rates)};
}
