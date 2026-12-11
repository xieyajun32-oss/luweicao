import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import {createRequire} from 'node:module';
const {JSDOM,VirtualConsole}=createRequire(import.meta.url)(process.env.BTC_JSDOM_MODULE||'jsdom');
import path from 'node:path';
import {webcrypto} from 'node:crypto';import {File} from 'node:buffer';
const root=path.resolve(import.meta.dirname,'..');
const html=await fs.readFile(path.join(root,'static/system/index.html'),'utf8');
const jsErrors=[],writes=[],requests=[],submittedItems=[],uploadedFiles=[];
const vc=new VirtualConsole();vc.on('jsdomError',e=>jsErrors.push(e.message));
const dom=new JSDOM(html,{url:'https://preview.test/system/',runScripts:'outside-only',virtualConsole:vc,pretendToBeVisual:true});
const win=dom.window,doc=win.document,ctx=dom.getInternalVMContext();
win.Blob=Blob;win.FormData=FormData;
const state={days:{'2026-11-09':{parts:['计划','','实际','感受'],raw:'既有正式日记原文',photo:null}},drafts:{},draftPhotos:{},weeks:{},mem:[],inbox:{
 training11:{id:'training11',date:'2026-11-11',status:'已归档',domains:['健康'],text:'力量训练记录：哑铃深蹲3组',files:[]},
 tennis10:{id:'tennis10',date:'2026-11-10',status:'已归档',domains:['健康'],text:'网球记录：发球训练45分钟',files:[]},
 diary10:{id:'diary10',date:'2026-11-10',status:'待整理',text:'20261110 晨夕日记\n第一篇最近日记独有正文',files:[{id:'photo10',name:'日记10.png',type:'image/png',cloud:true}]},
 diary11:{id:'diary11',date:'2026-11-11',status:'待确认',text:'20261111 晨夕日记\n第二篇最近日记独有正文',files:[{id:'photo11',name:'日记11.png',type:'image/png',cloud:true}]},
 reflection:{id:'reflection',date:'2026-11-12',status:'已归档',domains:['认知'],text:'20261026 所思所想\n反思原文',files:[]}
}};
state.inbox.checkA={id:'checkA',date:'2026-09-17',status:'已归档',domains:['健康'],source:'用户提交',text:'Anonymous existing exam',analysis:{kind:'检查',summary:'Anonymous exam A',facts:[{name:'Test marker',value:'12',unit:'unit'}]},files:[{id:'examFile',name:'anonymous-exam.png',type:'image/png',cloud:true}]};state.inbox.checkB={...state.inbox.checkA,id:'checkB',analysis:{kind:'检查',summary:'Anonymous exam B',facts:[]}};state.inbox.checkC={...state.inbox.checkA,id:'checkC',analysis:{kind:'检查',summary:'Anonymous exam C',facts:[]}};
const checkins=[{day:'2026-11-10',person:0,data:{阅读:{done:true,parts:[{name:'成人测试书',minutes:20,quantity:null}]},运动:{done:true,parts:[{name:'跳绳',minutes:10,quantity:1000}]},平板支撑:{done:true,parts:[{name:'平板支撑',minutes:0.5,quantity:null}]},铁剂:{done:true,parts:[]},孩子英语:{done:true,parts:[]}},version:'v1'},{day:'2026-11-10',person:1,data:{中文阅读:{done:true,parts:[{name:'孩子原有阅读内容',minutes:15,quantity:null}]}},version:'v2'}];
const projects=[];const fixtureToday=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date());const historyDay=n=>new Date(Date.parse(fixtureToday+'T00:00:00Z')-n*86400000).toISOString().slice(0,10);
win.localStorage.setItem('reed-v1',JSON.stringify(state));
win.localStorage.setItem('reed-checkins-v1',JSON.stringify({records:Object.fromEntries(checkins.map(r=>[r.day+'|'+r.person,r])),drafts:{},projects}));
win.URL.createObjectURL=()=> 'blob:https://preview.test/test-image';win.URL.revokeObjectURL=()=>{};
win.HTMLCanvasElement.prototype.getContext=()=>null;
const originalFiles=new Map();Object.defineProperty(win.crypto,'subtle',{value:webcrypto.subtle});
win.indexedDB={open(){const r={result:{transaction(){const tx={objectStore(){return {put(value){originalFiles.set(value.id,value);queueMicrotask(()=>tx.oncomplete?.())},get(id){const get={result:originalFiles.get(id)||{blob:new Blob(['test-image'],{type:'image/png'})}};queueMicrotask(()=>get.onsuccess?.());return get;}}}};return tx},close(){}}};queueMicrotask(()=>r.onsuccess?.());return r;}};
win.HTMLElement.prototype.scrollIntoView=function(){};
win.alert=message=>{throw Error('unexpected alert: '+message)};win.confirm=()=>true;
win.fetch=async(url,init={})=>{const u=new URL(url,'https://preview.test'),method=init.method||'GET';requests.push(method+' '+u.pathname);if(method!=='GET')writes.push(method+' '+u.pathname);let data={};
 if(u.pathname==='/api/inbox/items'&&method==='PUT'){const b=JSON.parse(init.body);submittedItems.push(b.item);data={verified:true,serverUpdated:'verified-fixture-version'};}
 else if(u.pathname==='/api/inbox/files'&&method==='POST'){uploadedFiles.push(init.body.get('file'));data={verified:true};}
 else if(u.pathname==='/api/session')data={configured:true,authenticated:true,databaseConfigured:true,aiConfigured:false};
 else if(u.pathname==='/api/inbox/items')data={items:Object.values(state.inbox),nextCursor:null};
 else if(u.pathname==='/api/checkins'&&u.searchParams.get('projects')==='1')data={projects};
 else if(u.pathname==='/api/checkins'&&method==='POST'){const b=JSON.parse(init.body);const project={person:b.person,item:b.name,group:b.group};projects.push(project);data={project,verified:true};}
 else if(u.pathname==='/api/checkins')data={records:checkins,next:null};
 else if(u.pathname==='/api/integrations/oura/status')data={connected:true,configured:true,freshness:[],sync:{status:'success',finishedAt:new Date().toISOString(),errors:[]}};
 else if(u.pathname==='/api/health/review'&&u.searchParams.get('history')==='1')data=u.searchParams.get('before')===historyDay(2)?{dates:[historyDay(3)],next:null}:{dates:[historyDay(1),historyDay(2)],next:historyDay(2)};
 else if(u.pathname==='/api/health/review'&&u.searchParams.get('date')===historyDay(2))data={review:{summary:'旧版历史内容',suggestions:[{text:'当时保存的建议'}],generatedAt:'旧版保存时间'}};
 else if(u.pathname==='/api/health/review')data={review:{date:u.searchParams.get('date'),summary:u.searchParams.get('date')===historyDay(1)?'昨日保留的总结原文':'恢复趋势需要关注',summaryImportant:true,generatedAt:new Date().toISOString(),insights:[{title:'恢复趋势需要关注',severity:'important',trend:'心率变异性平衡持续下降',reason:'睡眠不足是待核对因素，并非确定因果。',action:'今天按体感减少高强度训练。',followUp:'观察未来几晚是否止跌。',sourceIds:[]}],limitations:['当前接口未提供 Oura 体征雷达结果。']}};
 else if(u.pathname==='/api/memory')data={items:[]};
 else if(u.pathname==='/api/focus')data={record:null};
 else if(u.pathname==='/api/investments/btc')data={plan:null,version:null};
 return Response.json(data);
};
const inline=[...doc.querySelectorAll('script:not([src])')].map(x=>x.textContent).join('\n');
new vm.Script(inline,{filename:'index-inline.js'}).runInContext(ctx);
for(const p of ['workflows.js','views.js','image-ocr.js','inbox.js','health-model.js','health.js','memory.js','focus.js','btc.js','altcoins.js','project-research.js','health-articles.js']){
 const src=await fs.readFile(path.join(root,'static/system',p),'utf8');new vm.Script(src,{filename:p}).runInContext(ctx);
}
const model=new vm.SourceTextModule(await fs.readFile(path.join(root,'static/system/checkin-model.js'),'utf8'),{context:ctx,identifier:'checkin-model.js'});
const module=new vm.SourceTextModule(await fs.readFile(path.join(root,'static/system/checkins.js'),'utf8'),{context:ctx,identifier:'checkins.js'});
await model.link(()=>{throw Error('unexpected model import')});await module.link(spec=>{assert.equal(spec,'./checkin-model.js');return model});await module.evaluate();
const portfolioModel=new vm.SourceTextModule(await fs.readFile(path.join(root,'static/system/portfolio-model.js'),'utf8'),{context:ctx,identifier:'portfolio-model.js'});
const portfolioModule=new vm.SourceTextModule(await fs.readFile(path.join(root,'static/system/portfolio.js'),'utf8'),{context:ctx,identifier:'portfolio.js'});
await portfolioModule.link(spec=>{assert.equal(spec,'./portfolio-model.js');return portfolioModel;});
await portfolioModule.evaluate();
const btcLedgerModule=new vm.SourceTextModule(await fs.readFile(path.join(root,'static/system/btc-ledger.js'),'utf8'),{context:ctx,identifier:'btc-ledger.js'});
await btcLedgerModule.link(()=>{throw Error('unexpected BTC ledger import')});await btcLedgerModule.evaluate();
const settle=()=>new Promise(r=>setTimeout(r,20));await settle();

const {DatabaseSync}=await import('node:sqlite');
const sql=new DatabaseSync(':memory:');function prepare(q){let args=[];return{bind(...v){args=v;return this},async first(){return sql.prepare(q).get(...args)||null},async all(){return{results:sql.prepare(q).all(...args)}},async run(){return{meta:{changes:Number(sql.prepare(q).run(...args).changes)}}}}}
const btcEnv={PRIVATE_DB:{prepare,async batch(items){return Promise.all(items.map(s=>s.run()))}}};
const btcAPI=await import('../functions/api/investments/btc.js');
const daily={id:'runtime-daily',date:'2026-11-23',btcPrice:65000,jinjinMultiple:2,ma200Shares:0,executionPrice:65000,amount:100,executed:true,note:'Anonymous original'};
const special={id:'runtime-special',date:'2026-11-23',time:'10:30',receivedBtcQuantity:0.005,btcPrice:65000,condition:'Anonymous condition',strategy:'Anonymous strategy',fundingSource:'定投资金',executionPrice:65000,amount:300,executed:true,note:''};
const originalPlan={entries:[daily],specialEntries:[special],custom:{preserve:'original'}};
await btcAPI.onRequest({env:btcEnv,request:new Request('https://preview.test/api/investments/btc',{method:'PUT',body:JSON.stringify({plan:originalPlan,expectedVersion:null})})});
const portfolioAPI=await import('../functions/api/investments/portfolio.js');
const auth=await import('../lib/owner-auth.js');
const portfolioEnv={...btcEnv,OWNER_LOGIN_SECRET:'test-only-portfolio-secret'};
const portfolioToken=await auth.issueSession(portfolioEnv,'preview.test');
const realFetch=globalThis.fetch;
globalThis.fetch=async url=>{
 const u=new URL(url);
 if(u.hostname==='api.exchange.coinbase.com')return Response.json({price:'123.45',time:'2025-01-01T00:00:00Z'});
 if(u.hostname==='api.frankfurter.dev')return Response.json({base:'USD',date:'2025-01-01',rates:{CNY:7,HKD:7.8}});
 throw Error('Fixture does not use external data');
};
let offline=false;const fallbackFetch=win.fetch;
win.fetch=async(url,init={})=>{
 const u=new URL(url,'https://preview.test');
 if(u.pathname==='/api/investments/portfolio')return portfolioAPI.onRequest({env:portfolioEnv,request:new Request(u.href,{method:init.method||'GET',body:init.body,headers:{Origin:u.origin,Cookie:auth.cookieName+'='+portfolioToken}})});
 if(u.pathname!=='/api/investments/btc')return fallbackFetch(url,init);
 if(offline)throw Error('Anonymous offline');
 return btcAPI.onRequest({env:btcEnv,request:new Request(u.href,{method:init.method||'GET',body:init.body})});
};
win.eval("go('五个领域');selectDomain(1)");await settle();
const topTabs=[...doc.querySelectorAll('.investment-project-tabs button')];
assert.deepEqual(topTabs.map(el=>el.textContent),['仓位管理中心','BTC 投资计划','山寨投资计划']);
assert.equal(topTabs[0].getAttribute('aria-selected'),'true');
assert(doc.querySelector('.btc-plan').hidden);
const portfolio=()=>doc.querySelector('#portfolio-center');
assert(portfolio());
assert.deepEqual([...portfolio().querySelectorAll('.portfolio-actions button')].map(el=>el.textContent),['更新资产','保存月度快照']);
assert.deepEqual([...portfolio().querySelectorAll('h3')].map(el=>el.textContent),['资产仓位','平台分布','历史资产']);
const action=(name)=>portfolio().querySelector('[data-action="'+name+'"]').click();
action('update');await settle();
action('add');
const enter=(key,value)=>{
 const field=portfolio().querySelector('[data-field="'+key+'"]');field.value=value;
 field.dispatchEvent(new win.Event('input',{bubbles:true}));
};
enter('platform','隔离模拟钱包');enter('quantity','2');
const submit=mode=>portfolio().querySelector('[data-form="'+mode+'"]').dispatchEvent(new win.Event('submit',{cancelable:true,bubbles:true}));
submit('update');await settle();
assert(portfolio().textContent.includes('隔离模拟钱包'));
assert(portfolio().textContent.includes('1,728.3'));
action('update');await settle();
const manual=portfolio().querySelector('[data-quote-key="BTC"]');
assert(manual);
manual.value='130';
manual.dispatchEvent(new win.Event('input',{bubbles:true}));
submit('update');await settle();
assert(portfolio().textContent.includes('1,820'));
action('update');await settle();
assert(!portfolio().querySelector('[data-field="owner"]'),'BTC has no ownership selector');
action('add');
const editLast=(key,value)=>{
 const field=portfolio().querySelector('fieldset:last-of-type [data-field="'+key+'"]');field.value=value;
 field.dispatchEvent(new win.Event('input',{bubbles:true}));
};
editLast('asset','U');editLast('owner','老谢');editLast('platform','隔离模拟交易所');editLast('quantity','100');
const uQuote=portfolio().querySelector('[data-quote-key="U"]');
uQuote.value='1';uQuote.dispatchEvent(new win.Event('input',{bubbles:true}));
submit('update');await settle();
const ownerSummary=portfolio().querySelector('.portfolio-owner-summary');
assert(ownerSummary.textContent.includes('老谢资产'));assert(ownerSummary.textContent.includes('U 100'));assert(ownerSummary.textContent.includes('¥700.00'));
assert(portfolio().querySelector('.portfolio-metrics').textContent.includes('¥1,820.00'),'the owner subtotal must not be added to existing gross balances');


action('snapshot');submit('snapshot');await settle();
assert(portfolio().textContent.includes('月度快照已保存'));
assert(portfolio().textContent.includes('未记录本金变动'));
assert(!portfolio().textContent.includes('仓位数据暂时无法读写'));
assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM reed_portfolio_months').get().n,1);
const storedPortfolioSnapshot=JSON.parse(sql.prepare('SELECT payload FROM reed_portfolio_months').get().payload);
assert.equal(storedPortfolioSnapshot.total,1820);
assert.equal(storedPortfolioSnapshot.rows.find(row=>row.owner==='老谢').value,700);

const csv=portfolioModule.namespace.parseImport('月份,总资产,净新增本金,BTC\n2020-01,"1,234",0,400','history.csv');
assert.equal(csv[0].total,1234);assert.equal(csv[0].principal,0);assert.equal(csv[0].groups.BTC,400);
globalThis.fetch=realFetch;
win.eval("altSelect('alt')");await settle();assert(doc.querySelector('.altcoin-plan')||[...doc.querySelectorAll('#app h2')].some(el=>el.textContent.includes('山寨')));
win.eval("altSelect('btc');btcSelectTab('log')");await settle();assert(!doc.querySelector('.btc-plan').hidden);
assert.equal(doc.querySelector('[aria-label="成交额"]').value,'100');assert(doc.querySelector('#btc-overall').textContent.includes('400'));assert(doc.querySelector('#btc-protection-status'));assert(doc.querySelector('.btc-tabs'));assert.equal(doc.querySelector('.btc-plan').lastElementChild.className,'btc-backup');
assert.equal(doc.querySelectorAll('#btc-overall-summary > div').length,5);
assert.deepEqual([...doc.querySelectorAll('#btc-statistics > div > span')].map(el=>el.textContent),
 ['合计定投总天数','定投总份数','定投总额（美元）','定投均价（美元/BTC）']);
assert(doc.querySelector('#btc-statistics').nextElementSibling.classList.contains('btc-log'));
win.eval("btcSelectTab('plan')");assert(!doc.querySelector('#btc-statistics'));assert.equal(doc.querySelectorAll('#btc-overall-summary > div').length,5);
win.eval("btcSelectTab('log')");
assert(!doc.querySelector('#app .domain-intro'));assert(![...doc.querySelectorAll('#app h2')].some(h=>h.textContent==='资料入口 · 已归档资料'));
const amount=doc.querySelector('[aria-label="成交额"]');amount.value='250';win.Function(amount.getAttribute('oninput')).call(amount);assert.equal(JSON.parse(win.localStorage.getItem('reed-btc-draft-v1')).plan.entries[0].amount,250);await win.eval('btcSave()');
let saved=JSON.parse(sql.prepare("SELECT value FROM reed_connections WHERE id='btc-investment-plan'").get().value);assert.equal(saved.entries[0].amount,250);assert.equal(saved.specialEntries[0].amount,300);assert.deepEqual(saved.custom,{preserve:'original'});assert(!win.localStorage.getItem('reed-btc-draft-v1'));assert(doc.querySelector('#btc-save-status').textContent.includes('服务器历史版本已保留'));
await win.eval('btcReadHistory()');assert(doc.querySelector('.btc-backup details').textContent.includes('保存版本'));const historyID=win.eval('btcHistory.at(-1).id');await win.eval('btcReadSnapshot('+historyID+')');assert(doc.querySelector('.btc-plan pre').textContent.includes('Anonymous original'));
offline=true;win.eval("btcSetField('runtime-daily','note','Anonymous retained unsaved input')");await win.eval('btcSave()');assert(doc.querySelector('#btc-save-status').textContent.includes('保存失败'));assert(win.localStorage.getItem('reed-btc-draft-v1').includes('retained unsaved input'));assert.equal(JSON.parse(sql.prepare("SELECT value FROM reed_connections WHERE id='btc-investment-plan'").get().value).entries[0].note,'Anonymous original');
await win.eval('btcReloadCloud()');assert(!win.eval('btcLoaded'));assert(win.localStorage.getItem('reed-btc-draft-v1'));offline=false;await win.eval('btcReloadCloud()');assert(win.eval('btcConflict'));assert(doc.querySelector('[aria-label="成交额"]').disabled);assert(doc.querySelector('.btc-plan [role="alert"]').textContent.includes('本机内容'));win.eval('btcUseDraft()');await win.eval('btcSave()');assert.equal(JSON.parse(sql.prepare("SELECT value FROM reed_connections WHERE id='btc-investment-plan'").get().value).entries[0].note,'Anonymous retained unsaved input');
// The visible unlock action refreshes the cloud and archives stale local content, without PUT.
win.eval("btcRecoveryDraft={plan:JSON.parse(JSON.stringify(btcPlan)),baseVersion:'old-version'};btcRecoveryDraft.plan.entries[0].amount=9999;btcConflict=true;render()");const beforeUnlock=JSON.stringify(sql.prepare("SELECT * FROM reed_connections WHERE id='btc-investment-plan'").get());const resumeButton=[...doc.querySelectorAll('.btc-plan button')].find(el=>el.textContent==='以当前云端为准，恢复编辑');assert(resumeButton);await win.Function('return '+resumeButton.getAttribute('onclick')).call(resumeButton);assert(!win.eval('btcConflict'));assert(!doc.querySelector('[aria-label="成交额"]').disabled);assert.equal(doc.querySelector('[aria-label="成交额"]').value,'250');assert.equal(JSON.stringify(sql.prepare("SELECT * FROM reed_connections WHERE id='btc-investment-plan'").get()),beforeUnlock);assert(JSON.parse(win.localStorage.getItem('reed-btc-recovered-drafts-v1')).some(item=>item.plan?.entries?.[0]?.amount===9999));
const storageWrite=win.Storage.prototype.setItem;win.Storage.prototype.setItem=function(){throw Error('Anonymous quota exceeded')};win.eval("btcSetField('runtime-daily','note','Anonymous quota test')");assert(doc.querySelector('#btc-save-status').textContent.includes('本机备份写入失败'));win.Storage.prototype.setItem=storageWrite;await win.eval('btcSave()');
win.eval("btcSelectTab('special')");assert.equal(doc.querySelector('[aria-label="特殊情况"]').value,'Anonymous condition');assert.equal(doc.querySelector('[aria-label="资金口径"]').value,'定投资金');
// Exercise the visible V3 table with the real API, and verify existing journals and photos render.
win.eval("btcSelectTab('plan')");assert(doc.querySelector('.btc-plan').textContent.includes('第三版计划规则'));
const rulesDetails=[...doc.querySelectorAll('.btc-plan details')].find(el=>el.querySelector('summary')?.textContent==='历史策略');assert(rulesDetails&&!rulesDetails.open);
const privateConfig={schema:3,dcaBudget:90000,dipBudget:18000,shareValue:100,longTermPrice:48000,balancedPrice:36000,dipOrderAmount:4000,dipPrices:[35000,33000,31000,29000],endDate:'2027-05-01'};
const beforeImport=JSON.parse(sql.prepare("SELECT value FROM reed_connections WHERE id='btc-investment-plan'").get().value);
assert(!doc.querySelector('.btc-plan input[type=file]').disabled);
win.eval("btcSelectTab('log')");
assert(![...doc.querySelectorAll('.btc-plan button')].find(b=>b.textContent==='新增记录').disabled,'a missing plan must not disable new trade entry');
assert.equal(win.eval('btcV3Tier(46000)'),null,'no guessed price thresholds before activation');
win.eval("btcSelectTab('plan')");
const importControl=doc.querySelector('input[accept=".json,application/json"]');assert(importControl);
Object.defineProperty(importControl,'files',{value:[{size:1024,text:async()=>JSON.stringify(privateConfig)}]});
await win.eval('btcImportConfig')(importControl);
const afterImport=JSON.parse(sql.prepare("SELECT value FROM reed_connections WHERE id='btc-investment-plan'").get().value);
assert.deepEqual(afterImport,{...beforeImport,strategyV3:privateConfig});
win.eval("btcSelectTab('log')");assert.equal(doc.querySelectorAll('.btc-log-table tbody')[0].children.length,0);
const legacyBefore=structuredClone(win.eval('btcPlan.entries[0]'));
win.eval('btcAddEntry()');await win.eval('btcSave()');
const newRow=doc.querySelector('.btc-log-table tbody tr');
assert(!newRow.querySelector('input[type=time], [aria-label^="实际到账数量"]'));
const setInput=(name,value)=>{const el=newRow.querySelector('[aria-label="'+name+'"]');el.value=value;win.Function(el.getAttribute('oninput')).call(el)};
assert.equal(newRow.querySelector('[aria-label="金金倍数"]').value,'');
setInput('BTC价格','46000');setInput('金金倍数','5');setInput('成交价','45500');setInput('成交额','250');
assert.equal(newRow.querySelector('.btc-buy-total').textContent,'250');
const status=newRow.querySelector('[aria-label="是否执行"]');
const selectStatus=async value=>{status.value=value;win.Function(status.getAttribute('onchange')).call(status);await win.eval('btcSave()')};
await selectStatus('skipped');assert(newRow.querySelector('.btc-v3-done').hasAttribute('data-skipped'));
const checkbox=newRow.querySelector('[aria-label="勾选已执行"]');checkbox.checked=true;win.Function(checkbox.getAttribute('onchange')).call(checkbox);await win.eval('btcSave()');assert(checkbox.checked);assert.equal(status.value,'executed');
saved=JSON.parse(sql.prepare("SELECT value FROM reed_connections WHERE id='btc-investment-plan'").get().value);
assert.deepEqual(saved.entries[0],legacyBefore);assert.equal(saved.entries[1].executionStatus,'executed');
assert(doc.querySelector('#btc-statistics').textContent.includes('500'));
const buyHistory=structuredClone(saved);
win.eval("btcSelectTab('special')");
assert.equal(doc.querySelector('#btc-overall-summary').children.length,5);
assert.equal(doc.querySelector('#btc-special-statistics').children.length,3);
assert.deepEqual([...doc.querySelectorAll('.btc-sales th')].map(cell=>cell.textContent),
 ['编号','日期','BTC价格（美元）','特殊情况','策略','资金去向','成交价（美元）','成交额（美元）','是否执行','备注']);
assert(doc.querySelector('.btc-special-table').compareDocumentPosition(doc.querySelector('.btc-sales'))&win.Node.DOCUMENT_POSITION_FOLLOWING);
const clickSale=label=>{const button=[...doc.querySelectorAll('.btc-sales button')].find(item=>item.textContent===label);return win.Function('return '+button.getAttribute('onclick')).call(button);};
const saleField=(label,value,event='oninput',index=0)=>{
 const field=doc.querySelectorAll('.btc-sales [aria-label="'+label+'"]')[index];
 if(field.type==='checkbox')field.checked=value;else field.value=value;
 win.Function(field.getAttribute(event)).call(field);return field;
};
await clickSale('＋ 新增卖出记录');
assert(!doc.querySelector('.btc-special-table input[type=time], .btc-special-table [aria-label^="实际到账数量"]'));
saleField('卖出成交价','50000');
saleField('卖出成交额','250');
assert(!doc.querySelector('.btc-sales [aria-label^="实际卖出数量"]'));
assert.deepEqual([...doc.querySelectorAll('.btc-sales button')].map(button=>button.textContent),['＋ 新增卖出记录','保存记录']);
saleField('是否执行卖出',true,'onchange');
const summaryValue=id=>Object.fromEntries([...doc.querySelector('#'+id).children].map(card=>[card.querySelector('span').textContent,card.querySelector('strong').textContent]));
assert.equal(summaryValue('btc-sale-statistics')['累计卖出金额'],'$0');
await clickSale('保存记录');
assert.equal(summaryValue('btc-sale-statistics')['累计卖出金额'],'$250');
assert(doc.querySelector('.btc-ledger-details dl').textContent.includes('当前净投入金额$550'));
assert.equal(doc.querySelector('#btc-sale-executed-count').textContent,'已执行 1 笔');
assert.equal(summaryValue('btc-sale-statistics')['累计卖出数量'],'0.0050');
assert.equal(summaryValue('btc-overall-summary')['定投剩余资金'],'$89,450');
assert(doc.querySelector('#btc-overall-summary').textContent.includes('894.5份'));
assert.equal(summaryValue('btc-overall-summary')['抄底剩余资金'],'$18,000');
assert(doc.querySelector('#btc-overall-summary').textContent.includes('100%'));
assert.equal(summaryValue('btc-sale-statistics')['累计卖出均价'],'$50,000');
const unsafeVersion=win.eval('btcVersion');
const oversale=structuredClone(win.eval('btcPlan'));
oversale.sellEntries[0].actualQuantity=1;
const rejected=await btcAPI.onRequest({env:btcEnv,request:new Request('https://preview.test/api/investments/btc',
 {method:'PUT',body:JSON.stringify({plan:oversale,expectedVersion:unsafeVersion})})});
assert.equal(rejected.status,400);assert((await rejected.json()).error.includes('超过'));
const exported=()=>JSON.parse(sql.prepare("SELECT value FROM reed_connections WHERE id='btc-investment-plan'").get().value);
const sold=exported();
assert.deepEqual(sold.entries,buyHistory.entries);assert.deepEqual(sold.specialEntries,buyHistory.specialEntries);
assert.equal(sold.sellEntries.length,1);
assert.equal(sold.sellEntries[0].allocations.length,1);
assert(!Object.hasOwn(sold.sellEntries[0],'actualQuantity'));
saleField('资金去向','转出BTC投资计划','onchange');
saleField('备注','Edited simulation');
await clickSale('保存记录');
assert.equal(exported().sellEntries[0].note,'Edited simulation');
assert(doc.querySelector('.btc-ledger-details dl').textContent.includes('累计转出计划$250'));
const historical=exported();
const historicSale=historical.sellEntries[0];
historicSale.actualQuantity=0.004;
historicSale.allocations=[{id:'historic-a',destination:'定投资金',amount:100},{id:'historic-b',destination:'抄底资金',amount:150}];
const historicalSave=await btcAPI.onRequest({env:btcEnv,request:new Request('https://preview.test/api/investments/btc',
 {method:'PUT',body:JSON.stringify({plan:historical,expectedVersion:win.eval('btcVersion')})})});
assert(historicalSave.ok);
await win.eval('btcReloadCloud()');
assert.equal(doc.querySelectorAll('.btc-sales [aria-label="资金去向"]').length,2);
assert.equal(summaryValue('btc-sale-statistics')['累计卖出数量'],'0.0040');
assert.equal(summaryValue('btc-overall-summary')['抄底剩余资金'],'$18,150');
saleField('备注','Historical sale description');
await clickSale('保存记录');
assert.deepEqual(exported().sellEntries[0],{...historicSale,note:'Historical sale description'});
assert.deepEqual(exported().entries,buyHistory.entries);
assert.deepEqual(exported().specialEntries,buyHistory.specialEntries);
assert.equal(sql.prepare("SELECT count(*) n FROM reed_btc_history WHERE payload=?").get(JSON.stringify(sold)).n>=1,true);
saleField('是否执行卖出',false,'onchange');
await clickSale('保存记录');
assert.equal(summaryValue('btc-sale-statistics')['累计卖出金额'],'$0');
// Historical purchase metadata continues to contribute after the extra controls are removed.
win.eval("btcSetField('runtime-special','executionPrice','',true)");await win.eval('btcSave()');
assert.equal(exported().specialEntries[0].id,'runtime-special');
assert.equal(exported().specialEntries[0].time,'10:30');
assert.equal(exported().specialEntries[0].receivedBtcQuantity,0.005);
assert.equal(exported().specialEntries[0].executionPrice,null);
assert(!doc.querySelector('#btc-overall-summary').textContent.includes('持仓 数据不完整'));
win.eval("btcSetField('runtime-daily','executionPrice','')");await win.eval('btcSave()');
assert(doc.querySelector('#btc-overall-summary').textContent.includes('持仓 数据不完整'));
assert.equal(summaryValue('btc-overall-summary')['当前持仓成本'],'数据不完整');
win.eval("go('人生时间轴');selectNotebookNote('intake:diary11')");await settle();
assert(doc.querySelector('#notebookReader').textContent.includes('第二篇最近日记独有正文'));
assert(doc.querySelector('#notebookReader .note-photos img[src]'));
win.eval("selectNotebookNote('intake:diary10')");await settle();
assert(doc.querySelector('#notebookReader').textContent.includes('第一篇最近日记独有正文'));
assert(doc.querySelector('#notebookReader .note-photos img[src]'));
win.eval("go('五个领域')");
win.eval("selectDomain(0);healthSelect('总览')");await settle();assert(doc.querySelector('#healthReviewContent'));win.eval('selectDomain(2)');await settle();assert(doc.querySelector('.project-research'));assert.equal(jsErrors.length,0,jsErrors.join('\n'));assert(!requests.some(x=>/ocr|analy[sz]e/.test(x)));
console.log('BTC整页+实际API+SQLite：原交易展示、即时草稿、云端保存回读、历史只读、离线不丢输入、重读不覆盖草稿、手动恢复、特殊记录与扩展字段保留、健康投研入口保留：通过');win.close();
