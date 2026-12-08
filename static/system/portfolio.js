import { categories,platforms,ownership,canAssignOwner,monthInChina,previousMonth,netReturn,monthChange,valueHoldings,normalizeHoldings,quoteKey,quoteCurrency,withManualMarket } from './portfolio-model.js';

const api='/api/investments/portfolio';
const colors=['#b86d30','#526b9d','#477762','#9d6d7f','#86934e'];
const currency=new Intl.NumberFormat('zh-CN',{style:'currency',currency:'CNY',maximumFractionDigits:2});
const decimal=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:8});
const compact=new Intl.NumberFormat('zh-CN',{notation:'compact',maximumFractionDigits:1});
const time=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'});
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=value=>Number.isFinite(value)?currency.format(value):'—';
const number=value=>Number.isFinite(value)?decimal.format(value):'—';
const percent=value=>Number.isFinite(value)?(value*100).toFixed(2)+'%':'—';
const date=value=>!value?'—':value.length===10?value:Number.isFinite(Date.parse(value))?time.format(new Date(value)):'—';
const signed=value=>Number.isFinite(value)?(value>0?'+':'')+money(value):'—';

let panel=null,data=null,loading=false,busy=false,notice='',loadError='',quoteAttempted=false;
let edit=null,principal='',snapshotMode='capture',importRows=[],importName='',dialog='',selectedMonth='';
const expanded=new Set();

async function request(method='GET',body){
 const response=await fetch(api,{method,cache:'no-store',...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
 const result=await response.json();
 if(!response.ok)throw Error(result.error||'仓位数据请求失败');
 return result;
}
async function load(){
 if(loading)return;
 loading=true;loadError='';paint();
 try{
  const result=await request();
  if(!Array.isArray(result.holdings)||!Array.isArray(result.snapshots)||!result.market?.quotes||!result.market?.rates)throw Error('仓位数据格式异常');
  data=result;
  if(dialog!=='update')notice='';
 }
 catch(error){loadError=error.message;}
 finally{loading=false;paint();}
 if(data?.holdings.length&&!quoteAttempted){
  quoteAttempted=true;
  await refreshQuotes();
 }
}
async function refreshQuotes(){
 if(!data||busy)return;
 busy=true;paint();
 try{const {market}=await request('POST',{action:'quotes'});data.market=market;}
 catch(error){notice='行情未更新，继续使用最近有效报价。'+error.message;}
 finally{busy=false;paint();}
}
function activeIssues(rows,market){
 const keys=new Set(rows.filter(row=>row.quantity>0).map(row=>quoteKey(row)));
 if(rows.some(row=>row.quantity>0))keys.add('fx');
 return Object.entries(market.issues||{}).filter(([key])=>keys.has(key));
}
function quoteRanges(valuation) {
 const times=valuation.rows.filter(row=>row.quantity>0).flatMap(row=>[row.quote?.at,row.fx?.at]).filter(Boolean).sort();
 if(!times.length)return '暂无';
 return date(times[0])===date(times.at(-1))?date(times.at(-1)):date(times[0])+' 至 '+date(times.at(-1));
}
function chartRing(items,total){
 const valid=total>0;let end=0;
 const stops=items.flatMap(([value,index])=>{
  if(!valid||!value)return [];
  const start=end;end+=value/total*100;
  return [colors[index]+' '+start+'% '+Math.min(100,end)+'%'];
 });
 const gradient=stops.length?'conic-gradient('+stops.join(',')+')':'#e7eae2';
 return '<div class="portfolio-ring" role="img" aria-label="'+(valid?'五类资产仓位比例':'暂无完整仓位')+'" style="--portfolio-ring:'+gradient+'"><div><span>已估值</span><strong>'+esc(compact.format(items.reduce((sum,[value])=>sum+value,0)))+' 元</strong></div></div>';
}
function rowsTable(rows, showPlatform=true){
 if(!rows?.length)return '<p class="portfolio-muted">暂无持仓明细</p>';
 return '<div class="portfolio-scroll"><table class="portfolio-table"><thead><tr><th>资产</th>'+ (showPlatform?'<th>平台</th>':'')+
  '<th>数量</th><th>价格与报价时间</th><th>汇率</th><th>市值（¥）</th><th>占比</th></tr></thead><tbody>'+
  rows.map(row=>'<tr><td>'+esc(row.name?row.name+' '+row.symbol:row.cashKind||row.asset)+(row.owner===ownership[1]?'<small>'+ownership[1]+(row.includedInBalance?' · 已含在平台余额':'')+'</small>':'')+'</td>'+
   (showPlatform?'<td>'+esc(row.platform)+'</td>':'')+'<td>'+number(row.quantity)+'</td><td>'+number(row.quote?.price)+' '+esc(row.unit)+
   (row.quote?.at?'<small>'+esc([row.quote.source,date(row.quote.at)].filter(Boolean).join(' · '))+'</small>':'')+'</td><td>'+number(row.fx?.rate)+
   (row.fx?.at?'<small>'+esc([row.fx.source,date(row.fx.at)].filter(Boolean).join(' · '))+'</small>':'')+'</td><td>'+money(row.value)+'</td><td>'+percent(row.share)+'</td></tr>').join('')+
  '</tbody></table></div>';
}
function ownerSummary(valuation){
 const rows=valuation.rows.filter(row=>row.owner===ownership[1]&&canAssignOwner(row.asset));
 const total=rows.some(row=>row.value===null)?null:rows.reduce((sum,row)=>sum+row.value,0);
 const quantity=asset=>rows.filter(row=>row.asset===asset).reduce((sum,row)=>sum+row.quantity,0);
 return '<div class="portfolio-owner-summary"><strong>'+ownership[1]+'资产</strong><span>已含在总资产</span><span>U <b>'+number(quantity('U'))+
  '</b></span><span>港币 <b>'+number(quantity('港币'))+'</b></span><span>人民币市值 <b>'+money(total)+'</b></span></div>';
}
function assets(valuation){
 return '<section class="portfolio-paper"><h3>资产仓位</h3><div class="portfolio-allocation">'+chartRing(categories.map((asset,i)=>[valuation.groups[asset].value,i]),valuation.total)+
  '<div class="portfolio-legend">'+categories.map((asset,i)=>{
   const v=valuation.groups[asset];
   return '<details data-asset="'+i+'" '+(expanded.has(asset)?'open':'')+'><summary><span class="portfolio-asset-name"><i style="background:'+colors[i]+'"></i>'+asset+'</span><strong>'+
    money(v.value)+(v.missing?' <small>部分缺价</small>':'')+'</strong><span>'+percent(v.share)+'</span></summary>'+
    (expanded.has(asset)?rowsTable(valuation.rows.filter(row=>row.asset===asset&&!row.includedInBalance)):'')+'</details>';
  }).join('')+'</div></div>'+ownerSummary(valuation)+'</section>';
}
function distribution(valuation){
 return '<section class="portfolio-paper"><h3>平台分布</h3>'+(valuation.distribution.length?
  '<div class="portfolio-scroll"><table class="portfolio-table"><thead><tr><th>平台</th><th>市值（¥）</th><th>占比</th></tr></thead><tbody>'+
  valuation.distribution.map(item=>'<tr><td>'+esc(item.name)+'</td><td>'+money(item.value)+(item.missing?' <small>部分缺价</small>':'')+'</td><td>'+percent(item.share)+'</td></tr>').join('')+
  '</tbody></table></div>':'<p class="portfolio-muted">保存持仓后，按平台自动汇总。</p>')+'</section>';
}
function historical(snapshots){
 const focus=snapshots.find(row=>row.month===selectedMonth);
 return '<section class="portfolio-paper portfolio-history"><h3>历史资产</h3>'+(snapshots.length?
  '<h4>总资产趋势</h4><canvas class="portfolio-trend" aria-label="各月总资产趋势" role="img"></canvas><h4>历史仓位变化</h4>'+
  '<div class="portfolio-history-legend">'+categories.map((asset,i)=>'<span><i style="background:'+colors[i]+'"></i>'+asset+'</span>').join('')+'</div>'+
  '<div class="portfolio-history-bars">'+snapshots.map(row=>{
   const groups=Object.entries(row.groups||{});
   return '<button class="portfolio-month-bar" data-action="month" data-month="'+esc(row.month)+'" aria-label="查看 '+esc(row.month)+' 仓位" aria-pressed="'+(selectedMonth===row.month)+'"><span>'+esc(row.month)+
    '</span><span class="portfolio-bar">'+groups.map(([asset,item])=>'<span title="'+asset+' '+percent(item.share)+'" style="width:'+((item.share??0)*100)+'%;background:'+colors[categories.indexOf(asset)]+'"></span>').join('')+'</span>'+
    (groups.length<categories.length?'<small>部分明细缺失</small>':'')+'</button>';
  }).join('')+'</div><h4>月度资产明细</h4><div class="portfolio-scroll"><table class="portfolio-table"><thead><tr><th>月份</th><th>总资产（¥）</th><th>净新增本金（¥）</th><th>投资净收益（¥）</th></tr></thead><tbody>'+
  [...snapshots].reverse().map(row=>'<tr><td><button class="portfolio-text-button" data-action="month" data-month="'+esc(row.month)+'" aria-pressed="'+(selectedMonth===row.month)+'">'+esc(row.month)+'</button></td><td>'+money(row.total)+
   '</td><td>'+money(row.principal)+'</td><td>'+signed(netReturn(row,snapshots.find(item=>item.month===previousMonth(row.month))))+'</td></tr>').join('')+'</tbody></table></div>'+
  (focus?'<div class="portfolio-month-detail"><h4>'+esc(focus.month)+' 持仓明细</h4><p class="portfolio-muted">'+(focus.imported?'历史导入记录':'快照时间 '+esc(date(focus.capturedAt)))+'</p>'+
   (focus.rows?rowsTable(focus.rows):Object.keys(focus.groups||{}).length?'<p>'+Object.entries(focus.groups).map(([key,value])=>esc(key)+' '+money(value.value)+' · '+percent(value.share)).join('　')+'</p><p class="portfolio-muted">原记录没有逐项数量或价格。</p>':'<p class="portfolio-muted">原记录只包含总资产。</p>')+'</div>':'') :
  '<p class="portfolio-muted">保存月度快照或导入旧记录后，这里会显示资产变化。</p>')+'</section>';
}
function drawTrend(canvas,snapshots){
 if(!canvas||!snapshots.length)return;
 const width=canvas.clientWidth,height=canvas.clientHeight;
 if(!width||!height)return;
 const scale=window.devicePixelRatio||1;
 canvas.width=width*scale;canvas.height=height*scale;
 const ctx=canvas.getContext('2d');if(!ctx)return;
 ctx.scale(scale,scale);
 const left=66,right=16,top=14,bottom=27;
 const values=snapshots.map(row=>row.total),low=Math.min(...values),high=Math.max(...values),pad=(high-low||high||1)*.16;
 const floor=Math.max(0,low-pad),ceiling=high+pad;
 const index=month=>Number(month.slice(0,4))*12+Number(month.slice(5,7));
 const first=index(snapshots[0].month),last=index(snapshots.at(-1).month);
 const x=row=>last===first?(left+width-right)/2:left+(width-left-right)*(index(row.month)-first)/(last-first);
 const y=value=>top+(height-top-bottom)*(ceiling-value)/(ceiling-floor);
 ctx.font='12px system-ui';
 for(let i=0;i<3;i++){
  const value=floor+(ceiling-floor)*i/2,py=y(value);
  ctx.strokeStyle='#dce4da';ctx.beginPath();ctx.moveTo(left,py);ctx.lineTo(width-right,py);ctx.stroke();
  ctx.fillStyle='#53645b';ctx.fillText('¥'+compact.format(value),3,py+4);
 }
 ctx.strokeStyle='#396349';ctx.lineWidth=2;
 for(let i=1;i<snapshots.length;i++)if(index(snapshots[i].month)===index(snapshots[i-1].month)+1){
  ctx.beginPath();ctx.moveTo(x(snapshots[i-1]),y(values[i-1]));ctx.lineTo(x(snapshots[i]),y(values[i]));ctx.stroke();
 }
 ctx.fillStyle='#396349';
 snapshots.forEach((row,i)=>{ctx.beginPath();ctx.arc(x(row),y(values[i]),snapshots.length>36?2:3,0,Math.PI*2);ctx.fill();});
 ctx.fillStyle='#53645b';
 ctx.fillText(snapshots[0].month,left,height-5);
 if(snapshots.length>1)ctx.fillText(snapshots.at(-1).month,width-right-ctx.measureText(snapshots.at(-1).month).width,height-5);
}

function optionList(items,selected){
 return items.map(item=>'<option value="'+esc(item)+'" '+(item===selected?'selected':'')+'>'+esc(item)+'</option>').join('');
}
function field(row,key,label,{options,list,type='text',required=false}={}){
 const base=' data-id="'+esc(row.id)+'" data-field="'+key+'" '+(required?'required ':'');
 return '<label><span>'+label+'</span>'+(options?'<select'+base+'>'+optionList(options,row[key])+'</select>':
  '<input'+base+' type="'+type+'" '+(list?'list="portfolio-platforms" ':'')+
  (type==='number'?'min="0" step="any" inputmode="decimal" ':'maxlength="80" ')+
  'value="'+esc(row[key])+'">')+'</label>';
}
const editableRows = rows => (rows||[]).map(row=>({...row,owner:row.owner??ownership[0],quantity:String(row.quantity)}));
function draftManual(manual){
 const values=(records,field)=>Object.fromEntries(Object.entries(records||{}).map(([key,row])=>[key,String(row[field])]));
 return {quotes:values(manual?.quotes,'price'),rates:values(manual?.rates,'rate')};
}
function manualEditor(){
 const entries=new Map(),units=new Set();
 for(const row of edit.rows){
  const unit=quoteCurrency(row);
  if(unit!=='CNY')units.add(unit);
  if(row.asset==='港币')continue;
  const code=row.symbol?.normalize('NFKC').trim().toUpperCase().replace(/\.HK$/,'')??'';
  if(row.asset==='股票'&&(!code||row.market==='HK'&&!/^\d{1,5}$/.test(code)||row.market==='US'&&!/^[A-Z][A-Z0-9.-]{0,11}$/.test(code)))continue;
  const key=quoteKey({...row,symbol:row.market==='HK'?code.padStart(4,'0'):code});
  entries.set(key,{label:row.asset==='股票'?(row.market==='HK'?key.split(':')[1]+'.HK':key.split(':')[1]):row.asset,unit});
 }
 const market=withManualMarket(data.market,data.manual);
 const input=(group,key,label,current)=>'<label><span>'+esc(label)+'</span><input type="number" step="any" min="0" inputmode="decimal" data-manual="'+group+'" data-quote-key="'+esc(key)+'" value="'+esc(edit.manual[group][key])+'" placeholder="'+
  esc(current==null?'暂无有效报价':String(current))+'"></label>';
 const fields=[...entries].map(([key,item])=>input('quotes',key,item.label+' 单价（'+item.unit+'）',market.quotes[key]?.price));
 for(const unit of units)fields.push(input('rates',unit,'1 '+unit+' 折人民币',market.rates[unit]?.rate));
 return fields.length?'<p class="portfolio-muted">行情取不到时可填。清空已填值会恢复自动报价，之后更晚的有效自动报价会优先使用。</p><div class="portfolio-fields">'+fields.join('')+'</div>':'<p class="portfolio-muted">新增持仓并填写股票代码后，这里会出现对应单价和汇率。</p>';
}
function editor(){
 const names=[...new Set([...data.holdings,...edit.rows].map(row=>row.platform).filter(Boolean))];
 return '<section class="portfolio-paper portfolio-editor" aria-label="更新资产"><h3>更新资产</h3><p class="portfolio-muted">在上次保存的明细上修改。平台余额填写完整金额，已包含的老谢 U 或港币另记归属。</p>'+
  '<datalist id="portfolio-platforms">'+names.map(name=>'<option value="'+esc(name)+'"></option>').join('')+'</datalist><form data-form="update">'+
  edit.rows.map((row,index)=>{
   const types=row.asset==='股票'?['券商']:row.asset==='港币'?platforms:['交易所','钱包'];
   return '<fieldset><legend>持仓 '+(index+1)+'</legend><div class="portfolio-fields">'+
    field(row,'asset','资产',{options:categories})+
    (row.asset==='股票'?field(row,'market','市场',{options:['HK','US']})+field(row,'name','股票名称',{required:true})+field(row,'symbol','股票代码',{required:true}):'')+
    (row.asset==='港币'?field(row,'cashKind','港币用途',{options:['港股打新资金','其他港币现金']}):'')+
    (canAssignOwner(row.asset)?field(row,'owner','资产归属',{options:ownership}):'')+
    field(row,'platformType','平台类型',{options:types})+field(row,'platform','平台名称',{list:true,required:true})+
    field(row,'quantity','数量',{type:'number',required:true})+'</div><button type="button" class="portfolio-text-button portfolio-remove" data-action="remove" data-id="'+esc(row.id)+'">移除此项</button></fieldset>';
  }).join('')+'<details class="portfolio-manual" '+(edit.manualOpen?'open':'')+'><summary>手动报价（选填）</summary><div id="portfolio-manual-fields">'+manualEditor()+'</div></details><div class="portfolio-form-actions"><button type="button" data-action="add">新增持仓</button><button type="submit" class="portfolio-primary" '+(busy?'disabled':'')+'>保存持仓</button><button type="button" data-action="cancel" '+(busy?'disabled':'')+'>取消</button></div></form></section>';
}
function snapshotEditor(valuation,snapshots){
 const month=monthInChina(),hasSnapshot=snapshots.some(row=>row.month===month);
 return '<section class="portfolio-paper portfolio-editor" aria-label="保存月度快照"><h3>保存月度快照</h3><div class="portfolio-subtabs">'+
 ['capture','import'].map(mode=>'<button data-action="snapshot-mode" data-mode="'+mode+'" aria-pressed="'+(mode===snapshotMode)+'">'+(mode==='capture'?'本月快照':'导入历史')+'</button>').join('')+'</div>'+
 (snapshotMode==='capture'?
  '<p class="portfolio-muted">'+month+' · '+(hasSnapshot?'本月快照已保存。':'确认以下持仓和报价后保存。')+'</p>'+rowsTable(valuation.rows)+
  '<form data-form="snapshot"><label><span>本月净新增本金（人民币，选填）</span><input type="number" step="any" inputmode="decimal" data-principal value="'+esc(principal)+'" placeholder="转入减转出"></label><div class="portfolio-form-actions">'+
  '<button type="submit" class="portfolio-primary" '+(hasSnapshot||busy||valuation.missing||!data.version?'disabled':'')+'>保存 '+month+' 快照</button><button type="button" data-action="cancel" '+(busy?'disabled':'')+'>关闭</button></div></form>':
  '<form data-form="import"><label><span>选择历史 CSV 或 JSON</span><input type="file" data-import accept=".csv,.json,text/csv,application/json" '+(busy?'disabled':'')+'></label>'+
  '<p class="portfolio-muted">CSV 至少含「月份、总资产」，可附净新增本金和五类资产人民币市值。月份格式为 YYYY-MM。JSON 可保留逐项历史持仓和价格。</p>'+
  (importRows.length?'<p>'+esc(importName)+' · '+importRows.length+' 个月</p><div class="portfolio-scroll"><table class="portfolio-table"><thead><tr><th>月份</th><th>总资产（¥）</th><th>净新增本金（¥）</th><th>分类</th></tr></thead><tbody>'+
   importRows.map(row=>'<tr><td>'+esc(row.month)+'</td><td>'+money(row.total)+'</td><td>'+money(row.principal)+'</td><td>'+Object.keys(row.groups||{}).map(esc).join('、')+'</td></tr>').join('')+'</tbody></table></div>':'')+
  '<div class="portfolio-form-actions"><button type="submit" class="portfolio-primary" '+(!importRows.length||busy?'disabled':'')+'>保存导入</button><button type="button" data-action="cancel" '+(busy?'disabled':'')+'>关闭</button></div></form>')+'</section>';
}
function paint(){
 if(!panel?.isConnected)return;
 if(!data){
  panel.innerHTML='<section class="portfolio-paper"><h2>仓位管理中心</h2><p role="status">'+esc(loadError||'正在读取私人仓位…')+
   '</p>'+(loadError?'<button data-action="retry">重试读取</button>':'')+'</section>';
  return;
 }
 const {holdings,market,snapshots,version}=data,month=monthInChina();
 const effective=withManualMarket(market,data.manual),valuation=valueHoldings(holdings,effective.quotes,effective.rates);
 const prior=snapshots.find(row=>row.month===previousMonth(month));
 const present=snapshots.find(row=>row.month===month);
 const change=monthChange(version?valuation.total:null,prior?.total);
 const profit=netReturn(present,prior);
 const issues=activeIssues(valuation.rows,market).filter(([key])=>key==='fx'?valuation.rows.some(row=>row.quantity>0&&(!row.fx||row.fx.source!=='手动录入')):effective.quotes[key]?.source!=='手动录入');
 const metric=(label,value,sub='')=>'<div><span>'+label+'</span><strong>'+value+'</strong>'+(sub?'<small>'+sub+'</small>':'')+'</div>';
 panel.innerHTML='<section class="portfolio-paper portfolio-overview"><header><h2>仓位管理中心</h2><div class="portfolio-actions">'+
  '<button class="portfolio-primary" data-action="update" '+(busy?'disabled':'')+'>更新资产</button><button data-action="snapshot" '+(busy?'disabled':'')+'>保存月度快照</button></div></header>'+
  '<div class="portfolio-metrics">'+metric('当前总资产',version?money(valuation.total):'—',valuation.missing?'已估值 '+money(valuation.subtotal):'人民币')+
  metric('较上月变化',signed(change.change),percent(change.share))+
  metric('本月投资净收益',signed(profit),!present?'未保存本月快照':present.principal===null?'未记录本金变动':!prior?'缺上月快照':'按月度快照计算')+'</div>'+
  '<div class="portfolio-timestamps"><span>行情 '+esc(quoteRanges(valuation))+'</span><span>持仓 '+esc(date(version))+'</span></div>'+
  (valuation.missing?'<p class="portfolio-warning">有 '+valuation.missing+' 项缺少有效报价或汇率，总额和占比待补齐。</p>':'')+
  (issues.length?'<p class="portfolio-warning">'+issues.map(([key,value])=>esc((key==='fx'?'汇率':key)+' · '+value)).join('　')+'。有历史有效报价的项目继续用原价和原时间估值。</p>':'')+
  '<p role="status" class="portfolio-message">'+esc(notice||(busy?'正在处理…':''))+'</p></section>'+
  (dialog==='update'?editor():dialog==='snapshot'?snapshotEditor(valuation,snapshots):'')+
  '<div class="portfolio-grid">'+assets(valuation)+distribution(valuation)+'</div>'+historical(snapshots);
 drawTrend(panel.querySelector('canvas'),snapshots);
}
async function saveHoldings(){
 const draft=normalizeHoldings(edit.rows.map(row=>({...row,quantity:row.quantity===''?NaN:Number(row.quantity)})));
 const read=group=>Object.fromEntries(Object.entries(edit.manual[group]).map(([key,value])=>[key,value===''?null:Number(value)]));
 const result=await request('PUT',{holdings:draft,manual:{quotes:read('quotes'),rates:read('rates')},expectedVersion:edit.version});
 if(!result.verified)throw Error('持仓保存回执未核实');
 data.holdings=result.holdings;data.manual=result.manual;data.version=result.version;edit=null;dialog='';
 notice='持仓已保存。';
 try{const {market}=await request('POST',{action:'quotes'});data.market=market;}
 catch{notice+='行情未更新，继续使用最近有效报价。';}
}
function csvCells(text){
 const records=[];let cells=[],cell='',quoted=false;
 for(let index=0;index<text.length;index++){
  const character=text[index];
  if(character==='"'){
   if(quoted&&text[index+1]==='"'){cell+='"';index++;}
   else if(!cell||quoted)quoted=!quoted;
   else throw Error('CSV 引号格式不正确');
  }else if(!quoted&&character===','){cells.push(cell.trim());cell='';}
  else if(!quoted&&character==='\n'){
   cells.push(cell.trim());if(cells.some(Boolean))records.push(cells);cells=[];cell='';
  }else cell+=character;
 }
 if(quoted)throw Error('CSV 存在未闭合引号');
 cells.push(cell.trim());if(cells.some(Boolean))records.push(cells);
 return records;
}
export function parseImport(text,name){
 const clean=text.replace(/^\uFEFF/,'').trim();
 if(name.toLowerCase().endsWith('.json')){
  const data=JSON.parse(clean);
  if(!Array.isArray(data))throw Error('JSON 应为月度记录列表');
  return data;
 }
 const [header,...rows]=csvCells(clean);
 if(!header)throw Error('文件没有月度记录');
 const find=(...labels)=>header.findIndex(label=>labels.includes(label));
 const month=find('月份','month'),total=find('总资产','总资产（人民币）','total','totalCny'),principal=find('净新增本金','principal','netContribution');
 const groupIndex=categories.map(asset=>[asset,find(asset)]);
 if(month<0||total<0)throw Error('文件至少需要「月份」和「总资产」两列');
 const read=(row,index)=>index<0||!row[index]?null:Number(row[index].replace(/[¥￥,\s]/g,''));
 if(rows.some(row=>row.length!==header.length))throw Error('CSV 存在列数不一致的行');
 return rows.map(row=>({month:row[month],total:read(row,total),principal:read(row,principal),groups:Object.fromEntries(groupIndex.filter(([,index])=>index>=0&&row[index]).map(([asset,index])=>[asset,read(row,index)]))}));
}
async function onForm(event){
 const form=event.target;
 if(!form.matches('[data-form]'))return;
 event.preventDefault();
 if(busy)return;
 busy=true;notice='';paint();
 try{
  if(form.dataset.form==='update')await saveHoldings();
  else if(form.dataset.form==='snapshot'){
   const result=await request('POST',{action:'snapshot',principal:principal.trim()===''?null:Number(principal),expectedVersion:data.version});
   if(!result.verified)throw Error('月度快照保存回执未核实');
   data.snapshots=[...data.snapshots,result.snapshot].sort((a,b)=>a.month.localeCompare(b.month));
   selectedMonth=result.snapshot.month;principal='';dialog='';notice='月度快照已保存。';
  }else{
   const result=await request('POST',{action:'import',rows:importRows});
   if(!result.verified)throw Error('历史快照保存回执未核实');
   data.snapshots=result.snapshots;importRows=[];importName='';dialog='';notice='历史月度记录已导入。';
  }
 }catch(error){notice=error.message;}
 finally{busy=false;paint();}
}
function onClick(event){
 const toggle=event.target.closest('summary');
 if(toggle?.parentElement?.hasAttribute('data-asset')){
  event.preventDefault();const asset=categories[Number(toggle.parentElement.dataset.asset)];
  if(expanded.has(asset))expanded.delete(asset);else expanded.add(asset);
  paint();panel.querySelector('[data-asset="'+categories.indexOf(asset)+'"] summary')?.focus();return;
 }
 const button=event.target.closest('[data-action]');
 if(!button||busy)return;
 const {action,id,month,mode}=button.dataset;
 if(action==='retry'){load();return;}
 if(action==='update'){
  edit??={version:data.version,rows:editableRows(data.holdings),manual:draftManual(data.manual),
   manualOpen:data.holdings.some(row=>row.asset==='股票'&&!data.market.quotes[quoteKey(row)])};
  dialog='update';notice='';
 }
 if(action==='snapshot'){dialog='snapshot';snapshotMode='capture';notice='';}
 if(action==='add')edit.rows.push({id:crypto.randomUUID(),asset:'BTC',quantity:'',platform:'',platformType:'交易所',market:'HK',symbol:'',name:'',cashKind:'港股打新资金',owner:ownership[0]});
 if(action==='remove')edit.rows=edit.rows.filter(row=>row.id!==id);
 if(action==='cancel'){dialog='';edit=null;notice='';importRows=[];importName='';principal='';}
 if(action==='snapshot-mode'){snapshotMode=mode;notice='';}
 if(action==='month')selectedMonth=selectedMonth===month?'':month;
 paint();
 if(action==='update')refreshQuotes();
}
function onInput(event){
 const field=event.target;
 if(field.hasAttribute('data-principal')){principal=field.value;return;}
 if(!edit)return;
 if(field.dataset.manual){edit.manual[field.dataset.manual][field.dataset.quoteKey]=field.value;return;}
 if(!field.dataset.field)return;
 const row=edit.rows.find(item=>item.id===field.dataset.id);
 if(!row)return;
 const key=field.dataset.field;
 row[key]=field.value;
 if(key==='asset'){
  row.platformType=row.asset==='股票'?'券商':row.asset==='港币'?'银行':'交易所';
  if(!canAssignOwner(row.asset))row.owner=ownership[0];
  row.market||='HK';row.cashKind||='港股打新资金';paint();
 }else if(key==='symbol'||key==='market'){
  const block=panel.querySelector('#portfolio-manual-fields');if(block)block.innerHTML=manualEditor();
 }
}
async function onFile(event){
 if(!event.target.matches('[data-import]'))return;
 const file=event.target.files?.[0];
 if(!file)return;
 try{
  if(file.size>200000)throw Error('文件过大，请分批导入');
  const rows=parseImport(await file.text(),file.name);
  if(!rows.length||rows.length>100||rows.some(row=>!/^\d{4}-(0[1-9]|1[0-2])$/.test(row?.month)||!Number.isFinite(row.total)||row.total<0||
   (row.principal!=null&&!Number.isFinite(row.principal))||Object.entries(row.groups||{}).some(([key,val])=>!categories.includes(key)||!Number.isFinite(val)||val<0)))throw Error('月份格式或金额有误，或超过 100 个月');
  importRows=rows;importName=file.name;notice='';
 }catch(error){importRows=[];importName='';notice=error.message;}
 paint();
}
window.portfolioMount=function(anchor){
 panel=document.createElement('section');panel.className='portfolio-center';panel.id='portfolio-center';
 anchor.insertAdjacentElement('beforebegin',panel);
 panel.addEventListener('click',onClick);panel.addEventListener('input',onInput);
 panel.addEventListener('change',onFile);panel.addEventListener('submit',onForm);
 panel.addEventListener('toggle',event=>{if(edit&&event.target.matches?.('.portfolio-manual'))edit.manualOpen=event.target.open;},true);
 paint();
 if(!data&&!loading&&!loadError)load();
};
window.addEventListener('resize',()=>{if(panel?.isConnected&&data)drawTrend(panel.querySelector('canvas'),data.snapshots);});
window.addEventListener('beforeunload',event=>{
 if(edit&&(JSON.stringify(edit.rows)!==JSON.stringify(editableRows(data?.holdings))||JSON.stringify(edit.manual)!==JSON.stringify(draftManual(data?.manual)))){
  event.preventDefault();event.returnValue='';
 }
});
if(typeof render==='function'&&typeof page!=='undefined'&&page==='五个领域'&&typeof activeDomain!=='undefined'&&activeDomain===1)render();
