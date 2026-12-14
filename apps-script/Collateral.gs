// Owner-only synthetic collateral register. No legal lien or release is effected.
function collateralEvent_(state,input,actor,now){
 const a=state.applications.find(x=>x.id===input.applicationId);
 if(!a||!a.asset)throw Error('Asset financing application required');
 const history=a.collateralHistory||[];
 if(history.some(x=>x.kind==='release'))throw Error('Collateral release already recorded');
 const today=now.slice(0,10);
 const label=(v,max)=>{if(typeof v!=='string'||!v.trim()||v.length>max||/[\x00-\x1f]/.test(v))throw Error('Invalid collateral reference');return v.trim()};
 const money=v=>{if(!Number.isSafeInteger(v)||v<=0||v>100000000000)throw Error('Invalid valuation');return v};
 let record={applicationId:a.id,kind:input.kind,actor,created:now};
 if(input.kind==='valuation'){
 const date=mpesaDate_(input.date);if(date>today)throw Error('Future valuation date');
 const market=money(input.market),forced=money(input.forced);if(forced>market)throw Error('Forced sale value exceeds market value');
 const assetRef=label(input.assetRef,100);
 if(history.some(x=>x.kind==='valuation'&&x.assetRef!==assetRef))throw Error('Asset reference mismatch');
 if(state.applications.some(x=>x.id!==a.id&&(x.collateralHistory||[]).some(y=>y.kind==='valuation'&&y.assetRef.toLowerCase()===assetRef.toLowerCase())&&!(x.collateralHistory||[]).some(y=>y.kind==='release')))throw Error('Asset already registered to another unreleased application');
 Object.assign(record,{date,market,forced,assetRef,reportRef:label(input.reportRef,100)});
 }else if(input.kind==='insurance'){
 const start=mpesaDate_(input.start),expiry=mpesaDate_(input.expiry);if(expiry<start)throw Error('Insurance expiry before start');
 Object.assign(record,{start,expiry,policyRef:label(input.policyRef,100),insurer:label(input.insurer,100)});
 }else if(input.kind==='release'){
 const loan=state.loans.find(l=>l.applicationId===a.id);
 if(!loan||loan.status!=='CLOSED'||loan.schedule.some(r=>r.totalCents!==r.paidPrincipal+r.paidInterest))throw Error('Fully settled loan required');
 if(!history.some(x=>x.kind==='valuation'))throw Error('Registered collateral required');
 if(input.confirm!==true)throw Error('Confirm synthetic release record');
 Object.assign(record,{reference:label(input.reference,100)});
 }else throw Error('Unknown collateral event');
 return record;
}
function collateralSummary_(state,a,now){
 const history=a.collateralHistory||[],latest=k=>history.filter(x=>x.kind===k).slice(-1)[0]||null;
 const valuation=latest('valuation'),insurance=latest('insurance'),release=latest('release');
 const loan=state.loans.find(l=>l.applicationId===a.id);
 const outstanding=loan?loan.schedule.reduce((s,r)=>s+r.principalCents-r.paidPrincipal,0):a.principal;
 const today=now.slice(0,10);
 return {history,valuation,insurance,release,outstanding,originalLtv:valuation?a.principal/valuation.market:null,currentLtv:valuation?outstanding/valuation.market:null,forcedSaleLtv:valuation?outstanding/valuation.forced:null,insuranceStatus:!insurance?'Not recorded':today<insurance.start?'Not started':today>insurance.expiry?'Expired':'Within recorded dates',valuationAgeDays:valuation?Math.floor((Date.parse(today)-Date.parse(valuation.date))/86400000):null};
}
function saveCollateralEvent(requestId,input){
 requireOwner_();const actor=actor_();if(!actor.owner||!input||input.synthetic!==true)throw Error('Owner-only synthetic collateral');
 if(typeof requestId!=='string'||!/^[a-zA-Z0-9_][a-zA-Z0-9_-]{7,79}$/.test(requestId))throw Error('Invalid request ID');
 // Canonical input stored for safe retries, not caller-provided identity or timestamp.
 const payload={applicationId:input.applicationId,kind:input.kind};
 const keys={valuation:['date','market','forced','assetRef','reportRef'],insurance:['start','expiry','policyRef','insurer'],release:['reference','confirm']};
 if(!Object.prototype.hasOwnProperty.call(keys,input.kind))throw Error('Unknown collateral event');
 for(const k of keys[input.kind])payload[k]=input[k];
 const signature=JSON.stringify(payload);
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{const t=journalSheet_(),rows=journalRows_(t),state=replayJournal_(rows),old=rows.find(r=>r[0]===requestId);
 if(old){const record=JSON.parse(old[3]);if(old[2]!=='collateral'||rActor_(old)!==actor.email||record.signature!==signature)throw Error('Request ID conflict');return {duplicate:true};}
 const record={...collateralEvent_(state,payload,actor.email,new Date().toISOString()),signature};
 const next=journalCommand_(rows,requestId,'collateral',record);
 t.appendRow([requestId,record.created,'collateral',next.json,actor.email]);SpreadsheetApp.flush();return {duplicate:false};
 }finally{lock.releaseLock();}
}
function testCollateral(){
 requireOwner_();let s=newSandbox(),n=0;const act=(a,i)=>{const r=sandboxAction(s,a,i);s=r.state;return r.result};const check=v=>{if(!v)throw Error('Collateral assertion '+(n+1));n++},deny=f=>{let rejected=false;try{f()}catch(e){rejected=true}check(rejected)};
 const c=act('customer',{name:'Fictional'}),p=act('product',{name:'Demo asset',category:'asset',rate:12,periods:12,frequency:12,method:'flat'}),a=act('apply',{customerId:c.id,productId:p.id,principal:100000,cost:120000,deposit:20000,description:'Demo asset'});
 const now='2026-04-01T00:00:00Z',v={applicationId:a.id,kind:'valuation',date:'2026-03-31',market:150000,forced:110000,assetRef:'DEMO-1',reportRef:'REPORT-1'};
 const event=i=>collateralEvent_(s,i,'owner',now);
 deny(()=>event({...v,forced:160000}));deny(()=>event({...v,date:'2026-04-02'}));act('collateral',event(v));
 let summary=()=>collateralSummary_(s,s.applications[0],now);
 check(summary().originalLtv===2/3);check(summary().currentLtv===2/3);check(summary().valuationAgeDays===1);
 deny(()=>event({...v,assetRef:'OTHER'}));
 const a2=act('apply',{customerId:c.id,productId:p.id,principal:100000,cost:120000,deposit:20000,description:'Demo asset 2'});
 deny(()=>event({...v,applicationId:a2.id}));
 act('collateral',event({applicationId:a.id,kind:'insurance',start:'2026-01-01',expiry:'2026-03-31',policyRef:'DEMO',insurer:'Fictional'}));check(summary().insuranceStatus==='Expired');
 const release={applicationId:a.id,kind:'release',reference:'RELEASE-DEMO',confirm:true};deny(()=>event(release));
 act('approve',{id:a.id});const loan=act('disburse',{id:a.id});deny(()=>event(release));act('repay',{loanId:loan.id,amount:112000,reference:'DEMO-PAY'});
 check(summary().currentLtv===0);act('collateral',event(release));check(!!summary().release);deny(()=>event(release));check(summary().history.length===3);
 console.log('COLLATERAL TESTS PASSED: '+n);return n;
}
