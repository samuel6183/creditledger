// Owner-only synthetic assessment records. No raw statement text is persisted.
const ASSESSMENT_POLICY_V1={dti:40,buffer:20,stress:20};
function assessmentRecord_(state,input,actor,created,hash){
 const a=state.applications.find(x=>x.id===input.applicationId);
 if(!a||a.status!=='PENDING')throw Error('Pending application required');
 const p=state.products.find(x=>x.id===a.productId);
 if(!p||input.customerId!==a.customerId)throw Error('Customer/product mismatch');
 const manual=input.manual!==undefined,analysis=manual?manualAssessmentInput_(input.manual):mpesaAnalyze_(input.statement);
 const extra=manual?{expenses:0,debt:0}:input.extra;
 const result=affordabilityCalculate_(analysis,p,ASSESSMENT_POLICY_V1,extra);
 if(manual){result.version='manual-1.0.0';result.warnings=result.warnings.filter(w=>w!=='Statement reconciliation does not establish authenticity');result.warnings.push('Officer-entered monthly averages; no automated statement extraction or reconciliation. Independently verify original evidence.');}
 const fits=a.principal<=result.principal&&quoteLoan(a.principal,p.rate,p.periods,p.frequency,p.method).every(r=>r.totalCents<=result.periodCap);
 return {applicationId:a.id,customerId:a.customerId,productId:p.id,requested:a.principal,terms:{rate:p.rate,periods:p.periods,frequency:p.frequency,method:p.method},created,actor,hash,start:analysis.start,end:analysis.end,transactions:analysis.transactions,extra:{expenses:extra.expenses,debt:extra.debt},...(manual?{source:'MANUAL',manual:analysis.manual}:{}),result,fits};
}
function assessmentReady_(r){return !!r&&(r.source==='DOCUMENT_ONLY'?r.evidenceReviewed===true:r.fits===true);}
function documentOnlyRecord_(state,input,actor,created,hash,docs){
 const a=state.applications.find(x=>x.id===input.applicationId&&x.status==='PENDING'),p=a&&state.products.find(x=>x.id===a.productId);
 if(!a||!p||a.customerId!==input.customerId)throw Error('Pending matching application required');
 if(input.evidenceReviewed!==true)throw Error('Confirm external review of the uploaded statement');
 const notes=String(input.notes||'').trim();if(notes.length<5||notes.length>1000)throw Error('Enter 5–1000 characters of review notes');
 const d=docs.find(x=>x[0]===input.statementId&&x[1]===a.customerId&&x[3]==='M-Pesa statement'&&(!x[2]||x[2]===a.id));
 if(!d)throw Error('Select an uploaded borrower M-Pesa statement');
 return {applicationId:a.id,customerId:a.customerId,productId:p.id,requested:a.principal,terms:{rate:p.rate,periods:p.periods,frequency:p.frequency,method:p.method},created,actor,hash,source:'DOCUMENT_ONLY',statementId:d[0],evidenceReviewed:true,notes,fits:null,result:{warnings:['Statement uploaded and reviewed externally. No financial analysis or repayment-capacity calculation performed by CreditLedger. Independent lending decision required.']}};
}
function assessmentGate_(state,applicationId,now){
 const a=state.applications.find(x=>x.id===applicationId);
 const r=a&&a.assessment;
 if(!assessmentReady_(r)||r.requested!==a.principal||r.customerId!==a.customerId||r.productId!==a.productId)throw Error('Latest matching evidence review or affordable assessment required');
 const p=state.products.find(x=>x.id===a.productId);
 if(!p||['rate','periods','frequency','method'].some(k=>p[k]!==r.terms[k]))throw Error('Loan terms changed; reassess');
 const age=Date.parse(now)-Date.parse(r.created);
 if(!Number.isFinite(age)||age<0||age>30*86400000)throw Error('Assessment expired; reassess');
 return r;
}
function saveApplicationAssessment(requestId,input){
 const actor=actor_();requirePermission_(actor,'applications.write');if(!input||input.synthetic!==true)throw Error('Owner-only synthetic assessment');
 if(typeof requestId!=='string'||!/^[a-zA-Z0-9_][a-zA-Z0-9_-]{7,79}$/.test(requestId))throw Error('Invalid request ID');
 if(storageEnvironment_().mode!=='TEST')throw Error('TEST only');
 let canonical;
 if(input.documentOnly===true){canonical=JSON.stringify([input.applicationId,input.customerId,'DOCUMENT_ONLY',input.statementId,input.evidenceReviewed,String(input.notes||'').trim()]);}
 else if(input.manual!==undefined){const checked=manualAssessmentInput_(input.manual);canonical=JSON.stringify([input.applicationId,input.customerId,'MANUAL',checked.manual]);}
 else{if(!input.statement||typeof input.statement.tsv!=='string'||input.statement.tsv.length>1000000)throw Error('Invalid statement');canonical=JSON.stringify([input.applicationId,input.customerId,input.statement.start,input.statement.end,input.statement.opening,input.statement.closing,input.statement.tsv,input.extra.expenses,input.extra.debt]);}
 const hash=Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,canonical).map(x=>('0'+(x&255).toString(16)).slice(-2)).join('');
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
 const t=journalSheet_(),rows=journalRows_(t),state=replayJournal_(rows),existing=rows.find(r=>r[0]===requestId);
 if(existing){const old=JSON.parse(existing[3]);if(existing[2]!=='assessment'||rActor_(existing)!==actor.email||old.hash!==hash)throw Error('Request ID conflict');return {duplicate:true,record:old};}
 const record=input.documentOnly===true?documentOnlyRecord_(state,input,actor.email,new Date().toISOString(),hash,documentRows_(documentContext_().t)):assessmentRecord_(state,input,actor.email,new Date().toISOString(),hash);
 const next=journalCommand_(rows,requestId,'assessment',record);
 t.appendRow([requestId,record.created,'assessment',next.json,actor.email]);SpreadsheetApp.flush();return {duplicate:false,record};
 }finally{lock.releaseLock();}
}
function testApplicationAssessment(){
 requireOwner_();let s=newSandbox(),n=0;
 const act=(a,i)=>{const r=sandboxAction(s,a,i);s=r.state;return r.result};
 const c=act('customer',{name:'Fictional'}),p=act('product',{name:'Demo',category:'microloan',rate:18,periods:12,frequency:12,method:'reducing'});
 const a=act('apply',{customerId:c.id,productId:p.id,principal:100000});
 const now='2026-04-01T00:00:00Z',check=v=>{if(!v)throw Error('Assessment check '+(n+1));n++},deny=f=>{let rejected=false;try{f()}catch(e){rejected=true}check(rejected)};
 deny(()=>assessmentGate_(s,a.id,now));
 const input={applicationId:a.id,customerId:c.id,extra:{expenses:0,debt:0},statement:{start:'2026-01-01',end:'2026-03-31',opening:'0',closing:'180000',tsv:'receipt\tdate\tpaid_in\twithdrawn\tbalance\tcategory\nA1\t2026-01-01\t60000\t0\t60000\tincome\nA2\t2026-02-01\t60000\t0\t120000\tincome\nA3\t2026-03-01\t60000\t0\t180000\tincome'}};
 deny(()=>assessmentRecord_(s,{...input,customerId:'wrong'},'owner',now,'hash'));
 const r=assessmentRecord_(s,input,'owner',now,'hash');check(r.fits);act('assessment',r);check(s.applications[0].assessmentHistory.length===1);check(assessmentGate_(s,a.id,now).fits);
 deny(()=>assessmentGate_(s,a.id,'2026-05-02T00:00:00Z'));
 const bad=assessmentRecord_(s,{...input,extra:{expenses:99999999,debt:0}},'owner',now,'hash2');check(!bad.fits);act('assessment',bad);check(s.applications[0].assessmentHistory.length===2);deny(()=>assessmentGate_(s,a.id,now));
 console.log('APPLICATION ASSESSMENT TESTS PASSED: '+n);return n;
}

function manualAssessmentInput_(x){
 if(!x||typeof x!=='object')throw Error('Manual assessment required');
 const start=mpesaDate_(x.start),end=mpesaDate_(x.end),days=(Date.parse(end)-Date.parse(start))/86400000;
 if(days<0||days>366||start.slice(8)!=='01'||Number(end.slice(8))!==new Date(Date.UTC(Number(end.slice(0,4)),Number(end.slice(5,7)),0)).getUTCDate())throw Error('Use 3–12 complete calendar months');
 const months=(Number(end.slice(0,4))-Number(start.slice(0,4)))*12+Number(end.slice(5,7))-Number(start.slice(5,7))+1;
 if(months<3||months>12)throw Error('Use 3–12 complete calendar months');
 const values={};for(const k of ['income','expenses','debt','other']){if(!Number.isSafeInteger(x[k])||x[k]<0||x[k]>100000000000)throw Error('Invalid monthly '+k);values[k]=x[k];}
 const notes=typeof x.notes==='string'?x.notes.trim():'';if(notes.length<10||notes.length>1000)throw Error('Enter evidence and calculation notes (10–1000 characters)');
 if(x.reviewed!==true)throw Error('Confirm manual review of original evidence');
 return {start,end,transactions:null,monthly:Array.from({length:months},(_,i)=>i),totals:{income:values.income*months,outflow:(values.expenses+values.debt+values.other)*months,loanRepayments:values.debt*months,unclassifiedIn:0,unclassifiedOut:0},manual:{start,end,...values,notes,reviewed:true}};
}
function testManualAssessmentControls(){requireOwner_();let n=0;const check=x=>{if(!x)throw Error('Manual assessment check '+(n+1));n++},deny=f=>{let bad=false;try{f()}catch(e){bad=true}check(bad)},x={start:'2026-01-01',end:'2026-03-31',income:6000000,expenses:2800000,debt:500000,other:200000,notes:'Reviewed fictional evidence',reviewed:true},p={id:'P1',rate:18,periods:12,frequency:12,method:'reducing'},a=manualAssessmentInput_(x),r=affordabilityCalculate_(a,p,ASSESSMENT_POLICY_V1,{expenses:0,debt:0});check(a.transactions===null&&a.monthly.length===3);check(r.income===6000000&&r.expense===3000000&&r.debt===500000);check(r.monthlyCap===340000&&r.principal>0);check(quoteLoan(r.principal,p.rate,p.periods,p.frequency,p.method).every(v=>v.totalCents<=r.periodCap));check(affordabilityCalculate_(manualAssessmentInput_({...x,income:0}),p,ASSESSMENT_POLICY_V1,{expenses:0,debt:0}).principal===0);deny(()=>manualAssessmentInput_({...x,reviewed:false}));deny(()=>manualAssessmentInput_({...x,expenses:-1}));deny(()=>manualAssessmentInput_({...x,income:1.5}));deny(()=>manualAssessmentInput_({...x,start:'2026-01-02'}));deny(()=>manualAssessmentInput_({...x,end:'2026-02-28'}));deny(()=>manualAssessmentInput_({...x,notes:''}));const state={products:[p],applications:[{id:'A1',customerId:'C1',productId:'P1',principal:100000,status:'PENDING'}]},input={applicationId:'A1',customerId:'C1',manual:x},record=assessmentRecord_(state,input,'staff@example.invalid','2026-04-01T00:00:00Z','fixture');check(record.source==='MANUAL'&&record.transactions===null&&record.fits&&record.manual.notes===x.notes);deny(()=>assessmentRecord_(state,{...input,customerId:'C2'},'staff@example.invalid','2026-04-01T00:00:00Z','fixture'));console.log('MANUAL ASSESSMENT TESTS PASSED: '+n);return n;}

function testDocumentOnlyReview(){requireOwner_();let n=0;const check=x=>{if(!x)throw Error('Evidence check '+(n+1));n++},deny=f=>{let b=false;try{f()}catch(e){b=true}check(b)},p={id:'P1',rate:12,periods:12,frequency:12,method:'flat'},a={id:'A1',customerId:'C1',productId:'P1',principal:10000,status:'PENDING'},s={applications:[a],products:[p]},v={applicationId:'A1',customerId:'C1',statementId:'D1',evidenceReviewed:true,notes:'Externally reviewed'},d=[['D1','C1','','M-Pesa statement']],now='2026-12-15T00:00:00Z',run=x=>documentOnlyRecord_(s,x,'staff@example.invalid',now,'H',d);a.assessment=run(v);check(a.assessment.fits===null&&assessmentReady_(a.assessment));check(!('principal' in a.assessment.result));check(assessmentGate_(s,a.id,now)===a.assessment);deny(()=>run({...v,statementId:'other'}));deny(()=>run({...v,evidenceReviewed:false}));deny(()=>run({...v,customerId:'C2'}));deny(()=>assessmentGate_(s,a.id,'2027-02-01T00:00:00Z'));check(!assessmentReady_({fits:false}));console.log('DOCUMENT ONLY REVIEW TESTS PASSED: '+n);return n;}
