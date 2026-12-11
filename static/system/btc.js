/* BTC plan and execution records. Market quote import remains isolated until Jinjin exposes a readable endpoint. */
let btcPlan={entries:[]},btcVersion=null,btcLoaded=false,btcLoading=false,btcLoadError='',btcSaveBusy=false,btcActiveTab='plan',btcSavePromise=null,btcSavePending=false,btcSavedSnapshot='',btcConflict=false;
let btcAutoTimer=null,btcLastRead=0,btcRecoveryDraft=null,btcLocalWarning='',btcHistoryOpen=false,btcHistory=[],btcHistoryNext=null,btcSnapshot=null;
const btcEditorId=typeof crypto!=='undefined'&&typeof crypto.randomUUID==='function'?crypto.randomUUID():Date.now()+'-'+Math.random();
const btcDraftKey='reed-btc-draft-v1',btcReceiptKey='reed-btc-last-verified-v1';
function btcLocalRead(key){try{return typeof localStorage==='undefined'?null:JSON.parse(localStorage.getItem(key)||'null')}catch{return null}}
function btcLocalWrite(key,value){try{if(typeof localStorage==='undefined')return false;localStorage.setItem(key,JSON.stringify(value));if(localStorage.getItem(key)!==JSON.stringify(value))throw Error('回读失败');btcLocalWarning='';return true}catch{btcLocalWarning='本机备份写入失败，请及时下载备份；不代表已保存到云端。';return false}}
function btcPersistDraft(draft){const old=btcLocalRead(btcDraftKey);if(old?.plan&&old.editorId!==btcEditorId&&JSON.stringify(old.plan)!==JSON.stringify(draft.plan)){const archive=btcLocalRead('reed-btc-recovered-drafts-v1')||[];if(!btcLocalWrite('reed-btc-recovered-drafts-v1',[...archive,old]))return false}return btcLocalWrite(btcDraftKey,{...draft,editorId:btcEditorId})}
function btcRememberDraft(){if(!btcLoaded)return false;return btcPersistDraft({plan:btcPlan,baseVersion:btcVersion,savedSnapshot:btcSavedSnapshot,at:new Date().toISOString()})}
function btcClearDraft(payload=btcSavedSnapshot){try{const draft=btcLocalRead(btcDraftKey);if(draft?.plan&&JSON.stringify(draft.plan)!==payload)return;if(typeof localStorage!=='undefined')localStorage.removeItem(btcDraftKey)}catch{}}
function btcBackupReceipt(plan,version){const old=btcLocalRead(btcReceiptKey);if(old&&JSON.stringify(old.plan)!==JSON.stringify(plan)){const history=btcLocalRead('reed-btc-verified-history-v1')||[];if(!btcLocalWrite('reed-btc-verified-history-v1',[...history,old].slice(-30)))return}btcLocalWrite(btcReceiptKey,{plan,version,at:new Date().toISOString()})}
function btcUseDraft(){if(!btcRecoveryDraft)return;btcPlan=JSON.parse(JSON.stringify(btcRecoveryDraft.plan));const compatible=btcRecoveryDraft.baseVersion===btcVersion;btcConflict=!compatible;if(compatible){btcRecoveryDraft=null;btcRememberDraft()}render();btcSetStatus(compatible?'已恢复本机草稿到页面，请核对后保存；尚未覆盖云端。':'已展示保留版本；与云端不同，已暂停保存，请下载备份后核对。')}
async function btcKeepCloud(){
 if(btcSaveBusy||btcLoading)return;
 const startingPlan=JSON.stringify(btcPlan),startingVersion=btcVersion;btcLoading=true;let message='';
 btcSetStatus('正在核对最新云端记录，核实后恢复编辑；不会改写交易…');
 try{
  const response=await fetch('/api/investments/btc',{cache:'no-store'}),data=await response.json();
  if(!response.ok)throw Error(data.error||'云端读取失败');
  if(!data.plan||!btcReadablePlan(data.plan)||typeof data.version!=='string'||!data.version)throw Error('没有读取到完整的云端记录，未解除暂停');
  if(btcSaveBusy||btcVersion!==startingVersion||JSON.stringify(btcPlan)!==startingPlan)throw Error('核对期间出现新编辑或保存，请稍后重试');
  if(Date.parse(data.version)<Date.parse(startingVersion))throw Error('读取的云端版本早于本页版本，未解除暂停');
  const draft=btcLocalRead(btcDraftKey),receipt=btcLocalRead(btcReceiptKey),archive=btcLocalRead('reed-btc-recovered-drafts-v1')||[];
  const candidates=[btcRecoveryDraft,draft,receipt,btcLoaded&&startingPlan!==btcSavedSnapshot?{plan:btcPlan,baseVersion:btcVersion,at:new Date().toISOString()}:null].filter(item=>item?.plan);
  const preserved=[...archive];for(const item of candidates)if(!preserved.some(old=>JSON.stringify(old.plan)===JSON.stringify(item.plan)&&(old.baseVersion||old.version)===(item.baseVersion||item.version)))preserved.push(item);
  if(candidates.length&&!btcLocalWrite('reed-btc-recovered-drafts-v1',preserved))throw Error('旧草稿归档失败，请先下载备份后重试');
  if(!btcLocalWrite(btcReceiptKey,{plan:data.plan,version:data.version,at:new Date().toISOString()}))throw Error('当前云端副本保存失败，未解除暂停');
  if(draft?.plan)btcClearDraft(JSON.stringify(draft.plan));
  btcPlan=data.plan;btcVersion=data.version;btcSavedSnapshot=JSON.stringify(btcPlan);btcRecoveryDraft=null;btcConflict=false;btcLoaded=true;btcLoadError='';btcLastRead=Date.now();
  message='已按最新云端记录恢复编辑；旧草稿已归档，未改写任何交易。';
 }catch(error){btcConflict=true;btcLoadError=error.message||'恢复编辑失败';message='尚未恢复编辑：'+btcLoadError+'；原记录与草稿保留。'}
 finally{btcLoading=false;render();btcSetStatus(message)}
}
async function btcReloadCloud(){if(btcSaveBusy)return;if(btcLoaded&&(JSON.stringify(btcPlan)!==btcSavedSnapshot||btcRecoveryDraft)){const draft=btcRecoveryDraft||{plan:btcPlan,baseVersion:btcVersion,savedSnapshot:btcSavedSnapshot,at:new Date().toISOString()};if(!btcPersistDraft(draft)){btcSetStatus('本机草稿保留失败，已取消重新读取，请先下载备份');return}btcLoaded=false}await btcEnsureLoaded(true)}
function btcDownloadBackup(){const content={format:'reed-btc-backup-v1',exportedAt:new Date().toISOString(),origin:location.origin,cloudVersion:btcVersion,currentPlan:btcPlan,pendingDraft:btcLocalRead(btcDraftKey),lastVerified:btcLocalRead(btcReceiptKey),verifiedHistory:btcLocalRead('reed-btc-verified-history-v1')||[],archivedDrafts:btcLocalRead('reed-btc-recovered-drafts-v1')||[],selectedHistory:btcSnapshot};const blob=new Blob([JSON.stringify(content,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='BTC备份-'+new Date().toISOString().replaceAll(':','-')+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
async function btcReadHistory(more=false){try{const r=await fetch('/api/investments/btc?history=1'+(more&&btcHistoryNext?'&before='+btcHistoryNext:''),{cache:'no-store'}),d=await r.json();if(!r.ok)throw Error(d.error||'版本历史读取失败');btcHistory=more?[...btcHistory,...d.history]:d.history;btcHistoryNext=d.next;btcHistoryOpen=true;render()}catch(e){btcSetStatus(e.message)}}
async function btcReadSnapshot(id){try{const r=await fetch('/api/investments/btc?snapshot='+encodeURIComponent(id),{cache:'no-store'}),d=await r.json();if(!r.ok)throw Error(d.error||'历史版本未读到');btcSnapshot=d.snapshot;render()}catch(e){btcSetStatus(e.message)}}
function btcProtectionPanel(){return '<div class="btc-save-line"><button onclick="btcDownloadBackup()">下载BTC备份</button><button onclick="btcReadHistory()">查看保存版本</button><button onclick="btcReloadCloud()" '+(btcSaveBusy?'disabled':'')+'>核对云端最新数据</button></div>'+(btcRecoveryDraft||btcConflict?'<p role="alert">检测到未确认的本机内容或版本差异，已暂停保存。'+(btcRecoveryDraft?'<button onclick="btcUseDraft()">查看保留草稿</button>':'')+'<button onclick="btcKeepCloud()" '+(btcLoading||btcSaveBusy?'disabled':'')+'>以当前云端为准，恢复编辑</button></p>':'')+(btcLocalWarning?'<p role="alert">'+btcEsc(btcLocalWarning)+'</p>':'')+(btcHistoryOpen?'<details open><summary>BTC保存版本（只读，不自动恢复）</summary>'+btcHistory.map(r=>'<p>'+btcEsc(r.version)+' · '+r.entries+'条定投 / '+r.specialEntries+'条特殊记录 <button onclick="btcReadSnapshot('+r.id+')">查看此版本</button></p>').join('')+(btcHistoryNext?'<button onclick="btcReadHistory(true)">更早的版本</button>':'')+(btcSnapshot?'<p>已选历史版本 '+btcEsc(btcSnapshot.version)+'，可下载备份核对；未覆盖现有记录。</p><pre style="white-space:pre-wrap;max-height:360px;overflow:auto">'+btcEsc(JSON.stringify(btcSnapshot.plan,null,2))+'</pre>':'')+'</details>':'')}
function btcTier(price){
 const value=Number(price);if(!Number.isFinite(value)||value<=0)return null;
 if(value>=80000)return{n:0,label:'80,000 以上'};
 if(value>=75000)return{n:1,label:'75,000–80,000'};
 if(value>=72500)return{n:2,label:'72,500–75,000'};
 if(value>=70000)return{n:3,label:'70,000–72,500'};
 if(value>=67500)return{n:4,label:'67,500–70,000'};
 if(value>=65000)return{n:5,label:'65,000–67,500'};
 if(value>=62500)return{n:6,label:'62,500–65,000'};
 if(value>=60000)return{n:7,label:'60,000–62,500'};
 return{n:8,label:'60,000 以下'};
}
function btcNumber(value){if(value===null||value===undefined||value==='')return null;const n=Number(value);return Number.isFinite(n)&&n>=0?n:null}
function btcShares(row){const tier=btcTier(row.btcPrice),multiple=btcNumber(row.jinjinMultiple)??2;return tier?tier.n+multiple:null}
function btcTotalShares(row){const shares=btcShares(row);return shares===null?null:shares+(btcNumber(row.ma200Shares)??0)}
function btcReadablePlan(plan){
 if(plan?.strategyV3!==undefined&&!btcValidConfig(plan.strategyV3))return false;
 if(!Array.isArray(plan?.entries)||plan.specialEntries!==undefined&&!Array.isArray(plan.specialEntries))return false;
 if(plan.sellEntries!==undefined&&(!Array.isArray(plan.sellEntries)||!window.btcLedger))return false;
 const rows=[...plan.entries,...(plan.specialEntries||[])],ids=new Set();
 return rows.every(row=>{
  if(!row||typeof row.id!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(row.id)||ids.has(row.id)||typeof row.executed!=='boolean'||typeof row.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(row.date))return false;
  ids.add(row.id);
  if(row.strategyVersion===3&&(!Object.hasOwn(btcExecutionStates,row.executionStatus)||row.executed!==(row.executionStatus==='executed')||!btcFundingSources.includes(row.fundingSource)))return false;
  return ['btcPrice','jinjinMultiple','ma200Shares','executionPrice','amount'].every(key=>row[key]==null||row[key]===''||btcNumber(row[key])!==null);
 })&&(plan.sellEntries||[]).every(row=>{
  if(!window.btcLedger.validSale(row)||ids.has(row.id)||row.executed&&!row.deleted&&!window.btcLedger.saleDetails(row))return false;
  ids.add(row.id);return true;
 });
}
function btcInitialPlan(){return{entries:[],specialEntries:[]}}
async function btcEnsureLoaded(force=false){
 if(btcLoading||btcSaveBusy||!force&&btcLoadError)return;
 if(btcLoaded&&(JSON.stringify(btcPlan)!==btcSavedSnapshot||btcRecoveryDraft)){if(force)btcSetStatus('存在本机未确认的内容，请先下载备份并核对，未用云端覆盖');return}
 if(btcLoaded&&!force&&Date.now()-btcLastRead<15000)return;
 const startingVersion=btcVersion,wasLoaded=btcLoaded;btcLoading=true;btcLoadError='';
 try{const response=await fetch('/api/investments/btc',{cache:'no-store'}),data=await response.json();if(!response.ok)throw Error(data.error||'读取 BTC 记录失败');
  if(data.plan?.sellEntries&&!window.btcLedger)await import('/system/btc-ledger.js');
  if(!Object.prototype.hasOwnProperty.call(data,'plan')||data.plan!==null&&(!btcReadablePlan(data.plan)||typeof data.version!=='string'))throw Error('云端返回格式异常，已停止读写，不显示示例数据');
  if(wasLoaded&&(btcSaveBusy||btcVersion!==startingVersion||JSON.stringify(btcPlan)!==btcSavedSnapshot)){btcSetStatus('读取期间有新的编辑或保存，已保留当前输入，请稍后核对云端');return}
  const receipt=btcLocalRead(btcReceiptKey),draft=btcLocalRead(btcDraftKey);
  if(data.plan===null&&(receipt?.plan?.entries?.length||receipt?.plan?.specialEntries?.length||receipt?.plan?.sellEntries?.length))throw Error('云端没有返回此前已保存的BTC记录，已停止写入；本机最后确认版本仍保留，请下载备份并检查数据连接');
  btcVersion=data.version;btcPlan=data.plan||btcInitialPlan();btcSavedSnapshot=JSON.stringify(btcPlan);btcConflict=false;btcLoaded=true;btcLastRead=Date.now();
  if(draft?.plan&&Array.isArray(draft.plan.entries)&&JSON.stringify(draft.plan)!==btcSavedSnapshot){btcRecoveryDraft=draft;btcConflict=true}
  else if(draft?.plan){btcClearDraft()}
  if(receipt?.plan&&Array.isArray(receipt.plan.entries)&&(Date.parse(receipt.version)>Date.parse(btcVersion)||receipt.version===btcVersion&&JSON.stringify(receipt.plan)!==btcSavedSnapshot||['entries','specialEntries','sellEntries'].some(table=>(receipt.plan[table]||[]).some(old=>!(btcPlan[table]||[]).some(row=>row.id===old.id))))){btcRecoveryDraft??={plan:receipt.plan,baseVersion:receipt.version,at:receipt.at};btcConflict=true}
  if(!btcConflict&&data.plan)btcBackupReceipt(data.plan,data.version);
 }catch(error){btcLoadError=error.message||'读取失败';btcLoaded=false}
 finally{btcLoading=false;if(page==='五个领域'&&activeDomain===1)render()}
}
function btcEsc(value){return esc(value)}
function btcInput(row,key,label,type='number',special=false){const value=type==='number'?(btcNumber(row[key])??''):(row[key]||'');return '<input '+(!btcLoaded||btcConflict?'disabled ':'')+'aria-label="'+label+'" type="'+type+'" '+(type==='number'?(key==='jinjinMultiple'?'min="0" max="13" step="1" ':key==='receivedBtcQuantity'?'min="0.00000001" step="0.00000001" ':key==='ma200Shares'?'min="0" step="1" ':'min="0" step="0.01" '):'')+'value="'+btcEsc(value)+'" oninput="btcSetField(\''+btcEsc(row.id)+'\',\''+key+'\',this.value,'+special+')" onchange="btcSave()">'}
function btcBuyDate(row,special){
 return btcInput(row,'date','日期','date',special)+(window.btcLedger?'<div class="btc-trade-time">'+btcInput(row,'time','成交时间（北京时间，选填）','time',special)+'</div>':'');
}
function btcBuyAmount(row,special){
 const amount=btcInput(row,'amount','成交额','number',special);
 if(!window.btcLedger||btcFunding(row)==='杠杆资金')return amount;
 return amount+'<label class="btc-trade-time">到账 BTC'+btcInput(row,'receivedBtcQuantity','实际到账数量（BTC，选填）','number',special)+'</label>';
}
function btcDone(row,special=false){return '<label class="btc-done"><input type="checkbox" '+(row.executed?'checked':'')+' '+(!btcLoaded||btcConflict?'disabled':'')+' aria-label="是否执行" onchange="btcToggleExecuted(\''+btcEsc(row.id)+'\',this.checked,'+special+')"><span>'+(row.executed?'已执行':'待执行')+'</span></label>'}
function btcEntryRow(row,index){const tier=btcTier(row.btcPrice);return '<tr id="btc-row-'+btcEsc(row.id)+'"><td>'+(index+1)+'</td><td>'+btcInput(row,'date','日期','date')+'</td><td>'+btcInput(row,'btcPrice','BTC价格')+'</td><td class="btc-tier">'+(tier?btcEsc(tier.label):'待获取 BTC 价格')+'</td><td class="btc-price-parts">'+(tier?.n??'—')+'</td><td>'+btcInput(row,'jinjinMultiple','金金份数')+'</td><td class="btc-share-total">'+(btcShares(row)??'—')+'</td><td>'+btcInput({...row,ma200Shares:row.ma200Shares??0},'ma200Shares','ma200加投份数')+'</td><td class="btc-buy-total">'+(btcTotalShares(row)??'—')+'</td><td>'+btcInput(row,'executionPrice','成交价')+'</td><td>'+btcInput(row,'amount','成交额')+'</td><td>'+btcDone(row)+'</td><td>'+btcInput(row,'note','备注','text')+'</td></tr>'}
function btcEstimatedQuantity(row){const amount=btcNumber(row.amount),price=btcNumber(row.executionPrice);return amount!==null&&amount>0&&price!==null&&price>0?amount/price:null}
function btcTradeTotals(rows){
 let amount=0,pricedAmount=0,quantity=0,missingTradeData=false;
 for(const row of rows){
  const value=btcNumber(row.amount)??0,actual=btcNumber(row.receivedBtcQuantity),q=value>0&&actual>0?actual:btcEstimatedQuantity(row);
  amount+=value;
  if(q===null)missingTradeData=true;
  else{pricedAmount+=value;quantity+=q}
 }
 return {amount,quantity,missingTradeData,count:rows.length,average:quantity>0?pricedAmount/quantity:null};
}
function btcValidConfig(value){
 if(!value||typeof value!=='object'||Object.keys(value).length!==9)return false;
 const {dcaBudget,dipBudget,shareValue,longTermPrice,balancedPrice,dipOrderAmount,dipPrices,endDate,schema}=value;
 const positive=n=>typeof n==='number'&&Number.isFinite(n)&&n>0&&n<=1000000000;
 return schema===3&&[dcaBudget,dipBudget,shareValue,longTermPrice,balancedPrice,dipOrderAmount].every(positive)&&
  balancedPrice<longTermPrice&&dipOrderAmount*4<=dipBudget&&Array.isArray(dipPrices)&&dipPrices.length===4&&
  dipPrices.every((price,index)=>positive(price)&&(index===0||price<dipPrices[index-1]))&&
  typeof endDate==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(endDate);
}
function btcConfig(){return btcPlan.strategyV3||null}
const btcFundingSources=['定投资金','抄底资金','杠杆资金'];
function btcIsV3(row){return row.strategyVersion===3}
function btcV3Tier(price){
 const value=btcNumber(price),config=btcConfig();
 if(!value||!config)return null;
 const {longTermPrice,balancedPrice}=config;
 if(value>longTermPrice)return {label:'大于'+longTermPrice,multiple:0};
 if(value>=balancedPrice)return {label:balancedPrice+'–'+longTermPrice,multiple:0.5};
 return {label:'小于'+balancedPrice,multiple:1};
}
function btcV3Shares(row){
 const tier=btcV3Tier(row.btcPrice),multiple=btcNumber(row.jinjinMultiple);
 return tier&&multiple!==null?tier.multiple*multiple:null;
}
function btcFunding(row){return row.fundingSource==='额外资金'?'抄底资金':row.fundingSource||'定投资金'}
function btcExecuted(entries){return (entries||[]).filter(row=>row.executed)}
function btcTradingDays(rows){return new Set(rows.map(row=>row.date)).size}
function btcStatistics(){
 const rows=btcExecuted(btcPlan.entries).filter(row=>btcFunding(row)==='定投资金');
 return {...btcTradeTotals(rows),days:btcTradingDays(rows),shares:rows.reduce((sum,row)=>sum+((btcIsV3(row)?btcV3Shares(row):btcTotalShares(row))??0),0)};
}
function btcInvestmentTotals(){
 const rows=[...btcExecuted(btcPlan.entries),...btcExecuted(btcPlan.specialEntries)];
 const [dca,dip,leverage]=btcFundingSources.map(source=>btcTradeTotals(rows.filter(row=>btcFunding(row)===source)));
 const config=btcConfig(),budget=config?config.dcaBudget+config.dipBudget:null;
 return {all:btcTradeTotals(rows),dca,dip,leverage,budget,position:budget?(dca.amount+dip.amount)/budget*100:null};
}
function btcFormat(value){return typeof value==='number'?value.toLocaleString('zh-CN',{maximumFractionDigits:2}):value??'—'}
function btcAverage(t){return t.average===null&&t.count?'无完整成交':t.average}
function btcStatCards(id,items){return '<div class="btc-statistics'+(id==='btc-overall-summary'?' btc-overall':'')+'" id="'+id+'">'+items.map(([label,value])=>'<div><span>'+label+'</span><strong>'+btcFormat(btcLoaded?value:null)+'</strong></div>').join('')+'</div>'}
function btcOverallPanel(){
 if(window.btcLedger)return btcSpotOverallPanel();
 const t=btcInvestmentTotals(),c=btcConfig(),dcaLeft=c?c.dcaBudget-t.dca.amount:null,dipLeft=c?c.dipBudget-t.dip.amount:null;
 return '<div id="btc-overall" class="btc-overall-wrap">'+btcStatCards('btc-overall-summary',[
  ['合计买入金额（美元）',t.all.amount],['买入单价（美元/BTC，估算）',btcAverage(t.all)],
  ['买入总仓位占比',t.position===null?null:btcFormat(t.position)+'%'],['定投剩余资金（美元）',dcaLeft],['定投剩余份数',c?dcaLeft/c.shareValue:null],
  ['抄底剩余资金（美元）',dipLeft],['抄底剩余比例',c?btcFormat(dipLeft/c.dipBudget*100)+'%':null]
 ])+'<p class="btc-footnote">成交额合计含所有已执行且已填金额的记录。均价用成交价和成交额齐全的已执行记录计算，缺项暂不计入均价。总仓位占比按已用定投及抄底资金 ÷ 两类配置预算之和计算。杠杆成交计入买入总额和估算均价，单独计资金口径。历史「额外资金」按抄底资金计入。已执行记录缺少成交额时，余额按已填金额估算。</p></div>';
}
function btcStatisticsPanel(){
 const t=btcStatistics();
 return btcStatCards('btc-statistics',[['合计定投总天数',t.days],['定投总份数',t.shares],['定投总额（美元）',t.amount],['定投均价（美元/BTC）',btcAverage(t)]]);
}
function btcSpecialStatisticsPanel(){
 if(window.btcLedger)return btcSpecialTradeStatistics();
 const rows=btcExecuted(btcPlan.specialEntries),t=btcTradeTotals(rows);
 return btcStatCards('btc-special-statistics',[['合计买入总天数',btcTradingDays(rows)],['买入总额（美元）',t.amount],['买入均价（美元/BTC）',btcAverage(t)]]);
}
function btcSaveLine(special=false){return '<div class="btc-save-line"><button onclick="btcAddEntry('+special+')" '+(!btcLoaded||btcConflict?'disabled':'')+'>新增记录</button><button onclick="btcSave()" '+(!btcLoaded||btcConflict?'disabled':'')+'>保存记录</button><span id="btc-save-status" role="status">'+btcEsc(btcStatusText())+'</span></div>'}
function btcStatusText(){return btcConflict?'检测到版本差异或未确认草稿，已暂停保存，请先下载备份并核对':btcLoadError?'记录暂时无法读取：'+btcLoadError:btcLoading?'正在读取记录…':btcSaveBusy?'正在保存最新修改…':btcLoaded?(JSON.stringify(btcPlan)===btcSavedSnapshot?(btcVersion?'云端版本：'+btcVersion+'；已读取并保留本机确认副本':'云端尚无已保存的BTC记录；未使用示例交易'):'存在尚未保存的修改（本机草稿不等于云端保存）'):''}
function btcFundingInput(row,special=false){
 const options=btcFundingSources.includes(row.fundingSource)||!row.fundingSource?btcFundingSources:[row.fundingSource,...btcFundingSources];
 return '<select '+(!btcLoaded||btcConflict?'disabled ':'')+'aria-label="资金口径" onchange="btcSetField(\''+btcEsc(row.id)+'\',\'fundingSource\',this.value,'+special+');btcSave()">'+options.map(value=>'<option '+((row.fundingSource||'定投资金')===value?'selected':'')+'>'+btcEsc(value)+'</option>').join('')+'</select>';
}
function btcSpecialRow(row,index){return '<tr id="btc-special-'+btcEsc(row.id)+'"><td>'+(index+1)+'</td><td>'+btcBuyDate(row,true)+'</td><td>'+btcInput(row,'btcPrice','BTC价格','number',true)+'</td><td>'+btcInput(row,'condition','特殊情况','text',true)+'</td><td>'+btcInput(row,'strategy','策略','text',true)+'</td><td>'+btcFundingInput(row,true)+'</td><td>'+btcInput(row,'executionPrice','成交价','number',true)+'</td><td>'+btcBuyAmount(row,true)+'</td><td>'+btcDone(row,true)+'</td><td>'+btcInput(row,'note','备注','text',true)+'</td></tr>'}
function btcSpecialPanel(){return '<section class="btc-paper btc-log"><div class="btc-section-head"><h3>特殊情况执行记录</h3></div>'+btcSpecialStatisticsPanel()+'<div class="btc-log-scroll"><table class="btc-log-table btc-special-table"><thead><tr>'+['编号','日期','BTC价格（美元）','特殊情况','策略','资金口径','成交价（美元）','成交额（美元）','是否执行','备注'].map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+(btcPlan.specialEntries||[]).map(btcSpecialRow).join('')+'</tbody></table></div>'+(!(btcPlan.specialEntries||[]).length?'<p class="btc-footnote">暂无特殊情况执行记录。</p>':'')+btcSaveLine(true)+(window.btcLedger?btcSalesTable():'')+'</section>'}
const btcV3Headers=['编号','日期','BTC价格','价格区间','链上价格倍数','金金倍数','执行份数','理论买入金额','成交价','成交额','资金口径','是否执行','备注'];
const btcExecutionStates={pending:'待执行',executed:'已执行',skipped:'未执行'};
function btcV3Status(row){
 const status=row.executionStatus,disabled=!btcLoaded||btcConflict?'disabled ':'',id=btcEsc(row.id);
 const selected=status==='skipped'?' data-skipped="true"':'';
 return '<span class="btc-done btc-v3-done"'+selected+'><input aria-label="勾选已执行" type="checkbox" '+disabled+
  (status==='executed'?'checked ':'')+'onchange="btcSetExecutionStatus(\''+id+'\',this.checked?\'executed\':\'pending\',this.parentElement)">'+
  '<select aria-label="是否执行" '+disabled+'onchange="btcSetExecutionStatus(\''+id+'\',this.value,this.parentElement)">'+
  Object.entries(btcExecutionStates).map(([value,label])=>'<option value="'+value+'" '+(status===value?'selected':'')+'>'+label+'</option>').join('')+
  '</select></span>';
}
function btcV3Cells(row){
 const tier=btcV3Tier(row.btcPrice),shares=btcV3Shares(row);
 return {'btc-tier':tier?.label,'btc-price-parts':tier?.multiple,'btc-share-total':shares,'btc-buy-total':shares===null?null:shares*btcConfig().shareValue};
}
function btcV3Row(row,index){
 const cells=btcV3Cells(row),cell=key=>'<td class="'+key+'">'+btcFormat(cells[key])+'</td>';
 return '<tr id="btc-row-'+btcEsc(row.id)+'"><td>'+(index+1)+'</td><td>'+btcInput(row,'date','日期','date')+'</td><td>'+btcInput(row,'btcPrice','BTC价格')+'</td>'+
 cell('btc-tier')+cell('btc-price-parts')+'<td>'+btcInput(row,'jinjinMultiple','金金倍数')+'</td>'+
 cell('btc-share-total')+cell('btc-buy-total')+'<td>'+btcInput(row,'executionPrice','成交价')+'</td><td>'+btcInput(row,'amount','成交额')+'</td><td>'+
 btcFundingInput(row)+'</td><td>'+btcV3Status(row)+'</td><td>'+btcInput(row,'note','备注','text')+'</td></tr>';
}
function btcV3Rules(){
 const c=btcConfig();
 if(!c)return '<section class="btc-paper"><h3>第三版计划规则</h3><p>私人计划尚未保存。买入记录仍可新增和保存。计划保存后会自动计算档位、份数和资金余额。</p><label>导入第三版私人配置 <input type="file" accept=".json,application/json" '+(!btcLoaded||btcConflict?'disabled ':'')+'onchange="btcImportConfig(this)"></label></section>';
 const pending=JSON.parse(btcSavedSnapshot||'{}').strategyV3?'':
  '<p role="status">第三版配置还未写入云端。</p><button onclick="btcSaveConfig()">重试保存计划</button>';
 const number=btcFormat;
 return `<section class="btc-paper">
 <h3>第三版计划规则</h3>${pending}
 <h4>总资金</h4><p>定投 ${number(c.dcaBudget)} 美元，抄底 ${number(c.dipBudget)} 美元。</p>
 <h4>定投</h4><p>定投资金分为 ${number(c.dcaBudget/c.shareValue)} 份，每份 ${number(c.shareValue)} 美元。执行份数＝手填金金倍数 × 链上价格倍数。</p>
 <table class="btc-rule-table"><thead><tr><th>BTC 价格（美元）</th><th>链上价格倍数</th><th>频率</th></tr></thead><tbody>
 <tr><td>高于长期成本参考价 ${number(c.longTermPrice)}</td><td>0</td><td>不投</td></tr>
 <tr><td>${number(c.balancedPrice)}–${number(c.longTermPrice)}（含两端）</td><td>0.5</td><td>周日上午按执行时刻的实时情况投入一周总份数</td></tr>
 <tr><td>低于均衡价格参考价 ${number(c.balancedPrice)}</td><td>1</td><td>每日定投</td></tr></tbody></table>
 <p>持续到 ${btcEsc(c.endDate)}。资金投完后增加资金投入。</p>
 <h4>右侧</h4><p>核心逻辑未变的情况下，突破 MA120 或年线，剩余仓位全部打入。</p>
 <h4>抄底</h4><p>四次各 ${number(c.dipOrderAmount)} 美元，价位为 ${c.dipPrices.map(number).join('／')} 美元。</p>
 <h4>卖出</h4><p>基本面改变时全部卖出。下轮牛市卖出，具体仓位再定。仓位过大时视情况卖出。</p>
 </section>`;
}
async function btcImportConfig(input){
 if(!btcLoaded||btcConflict||btcConfig()||!input.files?.length)return;
 const startingPlan=btcPlan;
 try{
  const file=input.files[0];
  if(file.size>8192)throw Error('配置文件过大');
  const config=JSON.parse(await file.text());
  if(!btcLoaded||btcConflict||startingPlan!==btcPlan||btcConfig())throw Error('读取配置期间记录已刷新，请重新导入');
  if(!btcValidConfig(config))throw Error('第三版配置格式不正确');
  await btcSaveConfig(config);
 }catch(error){btcSetStatus(error.message||'导入配置失败')}
}
async function btcSaveConfig(config=btcConfig()){
 if(!btcLoaded||btcConflict||!btcValidConfig(config))return false;
 const saved=JSON.parse(btcSavedSnapshot||'{}').strategyV3;
 if(saved)return false;
 btcPlan.strategyV3=config;
 render();
 await btcSave();
 const verified=Boolean(JSON.parse(btcSavedSnapshot||'{}').strategyV3);
 if(verified)render();
 return verified;
}
const btcActivationDigest='01513696f31f7ebb767895ca5a19a7068aa3cd3383271fc8bb048ba673b826dd';
async function btcDecodeActivation(token,digest=btcActivationDigest){
 if(!/^[A-Za-z0-9_-]{1,4096}$/.test(token))return null;
 const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));
 if(Array.from(new Uint8Array(hash),value=>value.toString(16).padStart(2,'0')).join('')!==digest)return null;
 const decoded=JSON.parse(atob(token.replaceAll('-','+').replaceAll('_','/')));
 return btcValidConfig(decoded.config)?decoded.config:null;
}
async function btcActivateFromLink(){
 const prefix='#btc-v3-activate=';
 if(!location.hash.startsWith(prefix))return;
 const token=location.hash.slice(prefix.length);
 history.replaceState(null,'',location.pathname+location.search);
 try{
  const config=await btcDecodeActivation(token);
  if(!config)throw Error('私人计划链接无效');
  await btcEnsureLoaded(true);
  if(!btcLoaded||btcConflict)throw Error('请先核对云端记录或保留的草稿，再打开私人计划链接');
  const stored=JSON.parse(btcSavedSnapshot||'{}').strategyV3;
  if(stored&&Object.keys(config).some(key=>JSON.stringify(stored[key])!==JSON.stringify(config[key])))throw Error('云端已有另一份第三版计划，本次未覆盖');
  if(!stored&&!await btcSaveConfig(config))throw Error('云端保存尚未核实，请在计划规则里查看状态');
  activeDomain=1;go('五个领域');
  btcSetStatus('第三版计划已保存到私人数据库并核实');
 }catch(error){
  activeDomain=1;go('五个领域');
  btcSetStatus(error.message||'私人计划启用失败');
 }
}
window.addEventListener('load',btcActivateFromLink);
function btcV3Log(entries,history){
 return btcStatisticsPanel()+'<section class="btc-paper btc-log"><div class="btc-section-head"><h3>BTC 买入执行记录</h3></div><div class="btc-log-scroll"><table class="btc-log-table"><thead><tr>'+
 btcV3Headers.map(label=>'<th>'+label+'</th>').join('')+'</tr></thead><tbody>'+entries.map((row,index)=>btcV3Row(row,history.length+index)).join('')+
 '</tbody></table></div><p class="btc-footnote">价格和成交额按美元填写。理论买入金额按单日期份数计算，周日合并下单时按实填入成交额。</p>'+btcSaveLine()+'</section>'+
 btcHistoryLog(history);
}
function btcHistoryLog(entries){return '<details class="btc-paper"><summary>历史执行记录</summary><section class="btc-paper btc-log"><div class="btc-section-head"><div><h3>历史 BTC 买入执行记录</h3></div></div><div class="btc-log-scroll"><table class="btc-log-table"><thead><tr><th>编号</th><th>日期</th><th>BTC 价格（美元）</th><th>自动判定价格区间</th><th>价格份数</th><th>金金份数</th><th class="btc-revised">定投份数</th><th class="btc-revised">ma200加投份数</th><th class="btc-revised">合计买入份数</th><th>成交价（美元）</th><th>成交额（美元）</th><th>是否执行</th><th>备注</th></tr></thead><tbody>'+(btcLoading?'':entries.map(btcEntryRow).join(''))+'</tbody></table></div><p class="btc-footnote">定投份数 = 价格份数 + 金金份数；MA200 加投份数手动填入；合计买入份数 = 定投份数 + MA200 加投份数。</p></section></details>'}
function btcPanel(){
 const entries=btcPlan.entries||[],rulesTab=btcActiveTab==='plan';
 return '<section class="card btc-plan"><header class="btc-head"><div><h2>BTC 投资计划</h2></div><span>计划更新：2026-12-08 · 第三版</span></header>'+btcOverallPanel()+'<div class="btc-tabs" role="tablist" aria-label="BTC投资计划页面"><button role="tab" aria-selected="'+rulesTab+'" onclick="btcSelectTab(\'plan\')">计划规则</button><button role="tab" aria-selected="'+(btcActiveTab==='log')+'" onclick="btcSelectTab(\'log\')">买入执行记录</button><button role="tab" aria-selected="'+(btcActiveTab==='special')+'" onclick="btcSelectTab(\'special\')">特殊情况执行记录</button></div>'+(rulesTab?btcV3Rules()+'<details class="btc-paper"><summary>历史策略</summary><div class="btc-rule-grid"><section class="btc-paper"><div class="btc-section-head"><h3>定投规则</h3><small>计划有效期至 2027-03-30，或资金投入完为止</small></div><div class="btc-rules-list"><div><b>底仓</b><span>无</span></div><div><b>定投资金</b><span>剩余资金平均分成 1,000 份，每份 100 美元</span></div><div><b>价格份数</b><span>75,000–80,000：投 1 份；低于 75,000 后，每下跌 2,500 再加投 1 份；80,000 以上不投。</span></div><div class="btc-revised"><b>MA200 周均线</b><span>MA200 周均线以下，定投份数翻倍；MA200 加投份数手动填入。</span></div><div><b>时间频率</b><span>每日定投。单次投入份数按“价格份数 + 资金区间固定定投倍数”计算。</span></div></div><table class="btc-rule-table"><thead><tr><th>BTC 价格区间（美元）</th><th>价格份数</th><th>操作</th></tr></thead><tbody><tr><td>80,000 以上</td><td>0</td><td>不投</td></tr><tr><td>75,000–80,000</td><td>1</td><td>小额定投</td></tr><tr><td>72,500–75,000</td><td>2</td><td>加一点</td></tr><tr><td>70,000–72,500</td><td>3</td><td>继续加</td></tr><tr><td>67,500–70,000</td><td>4</td><td>明显加速</td></tr><tr><td>65,000–67,500</td><td>5</td><td>加速买</td></tr><tr><td>62,500–65,000</td><td>6</td><td>加速买</td></tr><tr><td>60,000–62,500</td><td>7</td><td>重视机会</td></tr><tr><td>60,000 以下</td><td>8</td><td>重视机会</td></tr></tbody></table><p class="btc-footnote">“资金区间固定定投倍数”沿用原计划口径；样稿未擅自补充其计算档位。</p></section><section class="btc-paper btc-side"><h3>特殊触发与资金口径</h3><table class="btc-trigger-table"><thead><tr><th>系统</th><th>触发条件</th><th>动作</th><th>资金口径</th></tr></thead><tbody><tr class="btc-revised"><td>恐慌指数</td><td>10–15</td><td>买入 30 份</td><td>定投资金</td></tr><tr class="btc-revised"><td>恐慌指数</td><td>10 以下</td><td>买入 60 份</td><td>定投资金</td></tr><tr><td>右侧</td><td>突破 MA120</td><td class="btc-revised">买入剩余仓位 50%</td><td>定投资金</td></tr><tr><td>右侧</td><td>突破年线</td><td>买入剩余全部仓位</td><td>定投资金</td></tr><tr><td>抄底 1</td><td>BTC 到 55,000</td><td>额外抄底 10%</td><td>额外资金</td></tr><tr><td>抄底 2</td><td>BTC 到 51,000</td><td>额外抄底 20%</td><td>额外资金</td></tr><tr><td>抄底 3</td><td>BTC 到 47,000</td><td>额外抄底 30%</td><td>额外资金</td></tr><tr><td>抄底 4</td><td>BTC 到 43,000</td><td>额外抄底 40%</td><td>额外资金</td></tr></tbody></table><h4>右侧原则</h4><p>若价格下跌后再次突破 MA120，买入剩余仓位的 50%；若价格突破年线将剩余资金全部买入，买入后不卖，如果再有跌破年线的时候，准备现金仓位打入。</p><h4>卖出原则</h4><p>买入后定投部分在下一轮牛市来临之前不卖出，均线部分视具体情况而定（根据趋势提前定）。</p></section></div></details>':btcActiveTab==='special'?btcSpecialPanel():btcV3Log(entries.filter(btcIsV3),entries.filter(row=>!btcIsV3(row))))+'<footer class="btc-backup">'+btcProtectionPanel()+'<p id="btc-protection-status" role="status">'+btcEsc(btcStatusText())+'</p></footer></section>'
}
function btcConfirmedPlan(){
 return btcSavedSnapshot?JSON.parse(btcSavedSnapshot):btcInitialPlan();
}
const btcIncomplete='数据不完整';
function btcCurrency(value,signed=false){
 if(typeof value!=='number')return value;
 return (value<0?'−':signed&&value>0?'+':'')+'$'+btcFormat(Math.abs(value));
}
function btcPercent(value){return value===null?null:btcFormat(value*100)+'%'}
function btcQuantity(value,minimum=0){
 return value===null?null:value.toLocaleString('zh-CN',{minimumFractionDigits:minimum,maximumFractionDigits:8});
}
function btcLedgerCards(id,items){
 return '<div id="'+id+'" class="btc-ledger-cards">'+items.map(({label,value,side,hint,tone})=>
  '<div class="btc-ledger-card"><div class="btc-ledger-card-label"><span>'+label+'</span>'+
  (side==null?'':'<small>'+btcEsc(btcFormat(btcLoaded?side:null))+'</small>')+'</div>'+
  '<strong'+(btcLoaded&&tone?' class="btc-ledger-'+tone+'"':'')+'>'+btcEsc(btcFormat(btcLoaded?value:null))+'</strong>'+
  (hint?'<small class="btc-ledger-card-hint">'+btcEsc(btcLoaded?hint:'—')+'</small>':'')+'</div>').join('')+'</div>';
}
function btcSpotOverallPanel(){
 const plan=btcConfirmedPlan(),t=window.btcLedger.position(plan);
 const leverage=btcTradeTotals([...btcExecuted(plan.entries),...btcExecuted(plan.specialEntries)].filter(row=>btcFunding(row)==='杠杆资金'));
 const quantity=t.quantity===null?btcIncomplete:btcQuantity(t.quantity)+' BTC';
 const ratio=t.missingBuyAmounts?btcIncomplete:btcFormat(btcPercent(t.netRatio));
 const netAverage=t.quantity===null||t.missingBuyAmounts&&t.quantity>0?btcIncomplete:btcCurrency(t.netAverage);
 const detail=(label,value)=>'<div><dt>'+label+'</dt><dd>'+btcEsc(btcFormat(value))+'</dd></div>';
 const details=btcLoaded?'<details class="btc-ledger-details"><summary>查看完整交易统计及计算说明</summary><dl>'+
  detail('现货累计买入金额',t.missingBuyAmounts?btcIncomplete:btcCurrency(t.buyTotal))+
  detail('当前净投入金额',t.missingBuyAmounts?btcIncomplete:btcCurrency(t.net))+
  detail('净投入成本均价（美元/BTC）',netAverage)+detail('累计转出计划',btcCurrency(t.transferred))+
  detail('累计卖出天数',t.sellDays)+(leverage.count?detail('杠杆累计买入金额',btcCurrency(leverage.amount))+
  detail('杠杆买入均价（美元/BTC）',btcCurrency(leverage.average)):'')+'</dl>'+
  '<p>持仓成本均价按移动加权平均成本法计算。资金占用为现货净投入除以计划初始总预算。卖出回款按资金去向计入定投、抄底或转出。</p>'+
  (t.unknownUnits||t.unknownCost||t.missingBuyAmounts?'<p>部分已执行买入缺少成交数据。可核对并补填对应记录的成交价或成交额。</p>':'')+'</details>':'';
 return '<div id="btc-overall" class="btc-overall-wrap btc-spot-summary">'+btcLedgerCards('btc-overall-summary',[
  {label:'当前持仓成本',value:btcCurrency(t.cost??btcIncomplete),hint:'持仓 '+quantity},
  {label:'持仓成本均价',value:btcCurrency(t.unknownCost?btcIncomplete:t.costAverage),hint:'资金占用 '+ratio},
  {label:'累计已实现收益',value:btcCurrency(t.realized??btcIncomplete,true),tone:t.realized>0?'gain':t.realized<0?'loss':'',hint:'累计卖出 '+btcCurrency(t.sellTotal)},
  {label:'定投剩余资金',value:btcCurrency(t.missingDcaAmounts?btcIncomplete:t.dcaLeft),side:t.sharesLeft===null||t.missingDcaAmounts?null:btcFormat(t.sharesLeft)+'份'},
  {label:'抄底剩余资金',value:btcCurrency(t.missingDipAmounts?btcIncomplete:t.dipLeft),side:t.missingDipAmounts?null:btcPercent(t.dipRatio)}
 ])+details+'</div>';
}
function btcSpecialTradeStatistics(){
 const plan=btcConfirmedPlan();
 const buys=btcExecuted(plan.specialEntries).filter(row=>btcFunding(row)!=='杠杆资金');
 const valid=buys.filter(row=>btcNumber(row.amount)>0&&(btcEstimatedQuantity(row)!==null||btcNumber(row.receivedBtcQuantity)>0));
 const buyTotal=buys.reduce((sum,row)=>sum+(btcNumber(row.amount)??0)+(btcNumber(row.buyFeeUSD)??0),0);
 const buy=window.btcLedger.position({specialEntries:valid});
 return btcStatCards('btc-special-statistics',[
  ['累计买入天数',btcTradingDays(buys)],['累计买入金额（美元）',buys.some(row=>!(btcNumber(row.amount)>0))?btcIncomplete:buyTotal],['累计买入均价（美元/BTC）',valid.length!==buys.length?btcIncomplete:buy.quantity>0?buy.buyTotal/buy.quantity:null]
 ]);
}
function btcSaleInput(row,key,label,type='number'){
 const automatic=key==='actualQuantity'?btcEstimatedQuantity(row):null;
 const step=key==='actualQuantity'?'0.00000001':'0.01';
 return '<input '+(!btcLoaded||btcConflict?'disabled ':'')+'aria-label="'+label+'" type="'+type+'" '+
 (type==='number'?'min="0" step="'+step+'" ':'')+(type==='text'?'maxlength="500" ':'')+
 'value="'+btcEsc(row[key]??'')+'" '+(automatic>0?'placeholder="'+automatic.toFixed(8)+'" ':'')+
 'oninput="btcSetSale(\''+btcEsc(row.id)+'\',\''+key+'\',this.value)">';
}
function btcSaleAllocation(row,part,split,first){
 const disabled=(!btcLoaded||btcConflict)?'disabled':'',id=btcEsc(row.id),partId=btcEsc(part.id);
 const destination='<select aria-label="资金去向" '+disabled+' onchange="btcSetAllocation(\''+id+'\',\''+partId+'\',\'destination\',this.value)">'+
 window.btcLedger.destinations.map(value=>'<option '+(part.destination===value?'selected':'')+'>'+value+'</option>').join('')+'</select>';
 if(!split)return destination;
 return destination+'<div class="btc-trade-time"><input type="number" min="0" step="0.01" aria-label="分配金额（美元）" value="'+btcEsc(part.amount??'')+'" '+disabled+
 ' oninput="btcSetAllocation(\''+id+'\',\''+partId+'\',\'amount\',this.value)">'+
 (!first?'<button type="button" class="btc-inline-action" '+disabled+' onclick="btcRemoveAllocation(\''+id+'\',\''+partId+'\')">移除</button>':'')+'</div>';
}
function btcSaleRows(row,index){
 const id=btcEsc(row.id),split=row.allocations.length>1,disabled=(!btcLoaded||btcConflict)?'disabled':'';
 const rowspan=' rowspan="'+row.allocations.length+'"';
 const executed='<label class="btc-done"><input type="checkbox" aria-label="是否执行卖出" '+(row.executed?'checked ':'')+disabled+
 ' onchange="btcSetSale(\''+id+'\',\'executed\',this.checked);this.nextElementSibling.textContent=this.checked?\'已执行\':\'待执行\'"><span>'+(row.executed?'已执行':'待执行')+'</span></label>';
 return '<tr id="btc-sale-'+id+'" data-btc-sale="'+id+'"><td'+rowspan+'>'+(index+1)+'</td><td'+rowspan+'>'+btcSaleInput(row,'date','卖出日期','date')+
 '<div class="btc-trade-time">'+btcSaleInput(row,'time','卖出时间（北京时间，选填）','time')+'</div></td><td'+rowspan+'>'+btcSaleInput(row,'btcPrice','BTC价格')+
 '</td><td'+rowspan+'>'+btcSaleInput(row,'condition','特殊情况','text')+'</td><td'+rowspan+'>'+btcSaleInput(row,'strategy','策略','text')+'</td><td>'+
 btcSaleAllocation(row,row.allocations[0],split,true)+'</td><td'+rowspan+'>'+btcSaleInput(row,'executionPrice','卖出成交价')+'</td><td'+rowspan+'>'+
 btcSaleInput(row,'amount','卖出成交额')+'<label class="btc-trade-time">数量（BTC）'+btcSaleInput(row,'actualQuantity','实际卖出数量（BTC，选填）')+'</label></td><td'+rowspan+'>'+
 executed+'</td><td'+rowspan+'>'+btcSaleInput(row,'note','备注','text')+'<div class="btc-trade-time"><button type="button" class="btc-inline-action" '+disabled+
 ' onclick="btcSplitSale(\''+id+'\')">拆分资金</button><button type="button" class="btc-inline-action" '+disabled+' onclick="btcDeleteSale(\''+id+'\')">删除</button></div></td></tr>'+
 row.allocations.slice(1).map(part=>'<tr data-btc-sale="'+id+'"><td>'+btcSaleAllocation(row,part,true,false)+'</td></tr>').join('');
}
function btcSaleStatistics(){
 const t=window.btcLedger.position(btcConfirmedPlan());
 return btcLedgerCards('btc-sale-statistics',[
  {label:'累计卖出金额',value:btcCurrency(t.sellTotal)},
  {label:'累计卖出数量',value:btcQuantity(t.soldUnits,4),hint:'BTC'},
  {label:'累计卖出均价',value:btcCurrency(t.sellAverage)}
 ]);
}
function btcSaleExecutedCount(){
 const count=(btcConfirmedPlan().sellEntries||[]).filter(row=>row.executed&&window.btcLedger.saleDetails(row)).length;
 return '<small id="btc-sale-executed-count">'+(btcLoaded?'已执行 '+count+' 笔':'—')+'</small>';
}
function btcSalesTable(){
 const rows=(btcPlan.sellEntries||[]).filter(row=>!row.deleted);
 const disabled=(!btcLoaded||btcConflict)?'disabled':'';
 return '<section class="btc-sales"><h3>卖出执行记录</h3>'+btcSaleStatistics()+'<div class="btc-log-scroll"><table class="btc-log-table btc-special-table">'+
 '<thead><tr>'+['编号','日期','BTC价格（美元）','特殊情况','策略','资金去向','成交价（美元）','成交额（美元）','是否执行','备注'].map(label=>'<th scope="col">'+label+'</th>').join('')+
 '</tr></thead><tbody>'+rows.map(btcSaleRows).join('')+'</tbody></table></div>'+
 (!rows.length?'<p class="btc-footnote">暂无卖出执行记录。</p>':'')+'<div class="btc-save-line"><button '+disabled+' onclick="btcAddSale()">＋ 新增卖出记录</button>'+
 '<button '+disabled+' onclick="btcSaveSale()">保存记录</button><span id="btc-sell-save-status" role="status">'+btcEsc(btcStatusText())+'</span>'+btcSaleExecutedCount()+'</div></section>';
}
function btcFindSale(id){
 return btcLoaded&&!btcConflict?btcPlan.sellEntries?.find(row=>row.id===id&&!row.deleted):null;
}
function btcMarkSaleDraft(){
 btcRememberDraft();btcSetStatus(btcStatusText());
}
function btcSetSale(id,key,value){
 const row=btcFindSale(id);
 if(!row)return;
 row[key]=['date','time','condition','strategy','note','executed'].includes(key)?value:btcNumber(value);
 if(key==='amount'&&row.allocations.length===1)row.allocations[0].amount=row.amount;
 if(key==='amount'||key==='executionPrice'){
  const quantity=btcEstimatedQuantity(row),field=document.getElementById('btc-sale-'+id)?.querySelector('[aria-label^="实际卖出数量"]');
  if(field)field.placeholder=quantity>0?quantity.toFixed(8):'';
 }
 btcMarkSaleDraft();
}
function btcSetAllocation(id,partId,key,value){
 const part=btcFindSale(id)?.allocations.find(item=>item.id===partId);
 if(!part)return;
 part[key]=key==='amount'?btcNumber(value):value;
 btcMarkSaleDraft();
}
function btcAddSale(){
 if(!btcLoaded||btcConflict)return;
 btcPlan.sellEntries??=[];
 btcPlan.sellEntries.push({id:'sale-'+crypto.randomUUID(),date:today,time:'',btcPrice:null,condition:'',strategy:'',executionPrice:null,amount:null,
  actualQuantity:null,executed:false,note:'',allocations:[{id:crypto.randomUUID(),destination:'定投资金',amount:null}]});
 btcMarkSaleDraft();render();
}
function btcSplitSale(id){
 const row=btcFindSale(id);
 if(!row||row.allocations.length>=20)return;
 row.allocations.push({id:crypto.randomUUID(),destination:window.btcLedger.destinations.find(value=>!row.allocations.some(part=>part.destination===value))||'定投资金',amount:null});
 btcMarkSaleDraft();render();
}
function btcRemoveAllocation(id,partId){
 const row=btcFindSale(id);
 if(!row||row.allocations.length<2)return;
 row.allocations=row.allocations.filter(part=>part.id!==partId);
 if(row.allocations.length===1)row.allocations[0].amount=row.amount;
 btcMarkSaleDraft();render();
}
function btcDeleteSale(id){
 const row=btcFindSale(id);
 if(!row||!confirm('删除这笔卖出记录？保存后将从统计移除，可在保存版本中查看原记录。'))return;
 row.deleted=true;btcMarkSaleDraft();render();
}
function btcSaveSale(){
 const invalid=btcPlan.sellEntries?.find(row=>!window.btcLedger.validSale(row)||row.executed&&!row.deleted&&!window.btcLedger.saleDetails(row));
 if(invalid){btcSetStatus('请核对卖出日期、成交价、成交额及数量，拆分金额合计须等于成交额。');return;}
 return btcSave();
}
function btcSelectTab(tab){btcActiveTab=tab;render()}
function btcSetField(id,key,value,special=false){if(!btcLoaded||btcConflict)return;const row=(special?btcPlan.specialEntries:btcPlan.entries)?.find(x=>x.id===id);if(!row)return;row[key]=['date','time','note','condition','strategy','fundingSource'].includes(key)?value:btcNumber(value);const el=document.getElementById('btc-row-'+id);if(!special&&el&&btcIsV3(row)){for(const [className,value] of Object.entries(btcV3Cells(row)))el.querySelector('.'+className).textContent=btcFormat(value)}else if(!special&&el){const tier=btcTier(row.btcPrice);el.querySelector('.btc-tier').textContent=tier?tier.label:'待获取 BTC 价格';el.querySelector('.btc-price-parts').textContent=tier?tier.n:'—';el.querySelector('.btc-share-total').textContent=btcShares(row)??'—';el.querySelector('.btc-buy-total').textContent=btcTotalShares(row)??'—'}btcRememberDraft();clearTimeout(btcAutoTimer);btcAutoTimer=setTimeout(()=>btcSave(),500);btcRefreshStatistics();btcSetStatus(btcStatusText())}
function btcRefreshStatistics(){
 const panels=[['btc-statistics',btcStatisticsPanel],['btc-overall',btcOverallPanel],['btc-special-statistics',btcSpecialStatisticsPanel],
  ['btc-sale-statistics',btcSaleStatistics],['btc-sale-executed-count',btcSaleExecutedCount]];
 for(const [id,panel] of panels){
  const el=document.getElementById(id);
  if(!el)continue;
  const wrapper=document.createElement('div');
  wrapper.innerHTML=panel();
  const wasOpen=el.querySelector?.('.btc-ledger-details[open]');
  if(wasOpen)wrapper.querySelector('.btc-ledger-details').open=true;
  el.replaceWith(wrapper.firstElementChild);
 }
}

function btcSetStatus(text){if(btcLocalWarning&&!text.includes(btcLocalWarning))text+='；'+btcLocalWarning;for(const id of ['btc-save-status','btc-sell-save-status','btc-protection-status']){const el=document.getElementById(id);if(el)el.textContent=text}}
function btcSave(){
 if(!btcLoaded||btcConflict)return Promise.resolve();
 if(!btcRememberDraft()){btcSetStatus('本机草稿备份失败，已暂停本次写入');return Promise.resolve()}
 clearTimeout(btcAutoTimer);btcSavePending=true;if(btcSavePromise)return btcSavePromise;
 btcSaveBusy=true;
 btcSavePromise=(async()=>{
  while(btcSavePending){
   btcSavePending=false;if(!btcRememberDraft()){btcSetStatus('本机草稿备份失败，已暂停本次写入');break}const payload=JSON.stringify(btcPlan);btcSetStatus('正在保存最新修改…');
   try{const response=await fetch('/api/investments/btc',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({plan:JSON.parse(payload),expectedVersion:btcVersion})}),data=await response.json();
    if(!response.ok){if(data.conflict)btcConflict=true;throw Error(data.error||'保存失败')}
    if(data.verified!==true||!data.version)throw Error('保存回执未核实');
    btcVersion=data.version;btcSavedSnapshot=payload;btcBackupReceipt(JSON.parse(payload),data.version);
    if(window.btcLedger)btcRefreshStatistics();
    if(JSON.stringify(btcPlan)!==payload)btcSavePending=true;
    if(!btcSavePending){btcClearDraft();btcRecoveryDraft=null;btcSetStatus('最新修改已保存到私人数据库并核实'+(data.backupVerified?'，服务器历史版本已保留':'')+(btcLocalWarning?'；'+btcLocalWarning:''))}else btcRememberDraft();
   }catch(error){btcSavePending=false;btcSetStatus('保存失败：'+(error.message||'未知错误')+'；原输入仍保留。'+(btcConflict?'请先核对云端版本。':'可点击“保存记录”重试。'));break}
  }
 })().finally(()=>{btcSaveBusy=false;btcSavePromise=null});
 return btcSavePromise;
}
function btcToggleExecuted(id,checked,special=false){if(!btcLoaded||btcConflict)return;const row=(special?btcPlan.specialEntries:btcPlan.entries)?.find(x=>x.id===id);if(!row)return;row.executed=!!checked;const label=document.querySelector('#btc-'+(special?'special-':'row-')+id+' .btc-done span');if(label)label.textContent=row.executed?'已执行':'待执行';btcRefreshStatistics();btcSave()}
function btcSetExecutionStatus(id,status,control){
 if(!btcLoaded||btcConflict||!Object.hasOwn(btcExecutionStates,status))return;
 const row=btcPlan.entries.find(item=>item.id===id&&btcIsV3(item));
 if(!row)return;
 row.executionStatus=status;
 row.executed=status==='executed';
 control.toggleAttribute('data-skipped',status==='skipped');
 control.querySelector('input').checked=row.executed;
 control.querySelector('select').value=status;
 btcRefreshStatistics();
 btcSave();
}
function btcAddEntry(special=false){
 if(!btcLoaded||btcConflict)return;
 const trade={date:today,btcPrice:null,executionPrice:null,amount:null,fundingSource:'定投资金',executed:false,note:''};
 if(special){
  btcPlan.specialEntries??=[];
  btcPlan.specialEntries.push({...trade,id:'special-'+crypto.randomUUID(),condition:'',strategy:''});
 }else{
  btcPlan.entries.push({...trade,id:'entry-'+crypto.randomUUID(),strategyVersion:3,jinjinMultiple:null,executionStatus:'pending'});
 }
 btcRememberDraft();render();btcSave();
}
window.addEventListener('beforeunload',event=>{if(btcLoaded&&(btcSaveBusy||JSON.stringify(btcPlan)!==btcSavedSnapshot)){btcRememberDraft();event.preventDefault();event.returnValue=''}});
const btcPreviousRender=render;render=function(){btcPreviousRender();if(page==='五个领域'&&activeDomain===1){const tabs=$('#app .domain-tabs');if(tabs){tabs.insertAdjacentHTML('afterend',btcPanel());btcEnsureLoaded()}}};


function btcCheckFreshness(){if(page==='五个领域'&&activeDomain===1&&typeof document!=='undefined'&&!document.hidden)btcEnsureLoaded(true)}
window.addEventListener('focus',btcCheckFreshness);if(typeof document!=='undefined')document.addEventListener?.('visibilitychange',btcCheckFreshness);
