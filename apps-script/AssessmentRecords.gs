// Owner-only synthetic assessment records. No raw statement text is persisted.
const ASSESSMENT_POLICY_V1={dti:40,buffer:20,stress:20};
function assessmentRecord_(state,input,actor,created,hash){
 const a=state.applications.find(x=>x.id===input.applicationId);
 if(!a||a.status!=='PENDING')throw Error('Pending application required');
 const p=state.products.find(x=>x.id===a.productId);
 if(!p||input.customerId!==a.customerId)throw Error('Customer/product mismatch');
 const analysis=mpesaAnalyze_(input.statement);
 const result=affordabilityCalculate_(analysis,p,ASSESSMENT_POLICY_V1,input.extra);
 const fits=a.principal<=result.principal&&quoteLoan(a.principal,p.rate,p.periods,p.frequency,p.method).every(r=>r.totalCents<=result.periodCap);
 return {applicationId:a.id,customerId:a.customerId,productId:p.id,requested:a.principal,terms:{rate:p.rate,periods:p.periods,frequency:p.frequency,method:p.method},created,actor,hash,start:analysis.start,end:analysis.end,transactions:analysis.transactions,extra:{expenses:input.extra.expenses,debt:input.extra.debt},result,fits};
}
function assessmentGate_(state,applicationId,now){
 const a=state.applications.find(x=>x.id===applicationId);
 const r=a&&a.assessment;
 if(!r||!r.fits||r.requested!==a.principal||r.customerId!==a.customerId||r.productId!==a.productId)throw Error('Latest matching affordable assessment required');
 const p=state.products.find(x=>x.id===a.productId);
 if(!p||['rate','periods','frequency','method'].some(k=>p[k]!==r.terms[k]))throw Error('Loan terms changed; reassess');
 const age=Date.parse(now)-Date.parse(r.created);
 if(!Number.isFinite(age)||age<0||age>30*86400000)throw Error('Assessment expired; reassess');
 return r;
}
function saveApplicationAssessment(requestId,input){
 const actor=actor_();requirePermission_(actor,'applications.write');if(!input||input.synthetic!==true)throw Error('Owner-only synthetic assessment');
 if(typeof requestId!=='string'||!/^[a-zA-Z0-9_][a-zA-Z0-9_-]{7,79}$/.test(requestId))throw Error('Invalid request ID');
 if(!input.statement||typeof input.statement.tsv!=='string'||input.statement.tsv.length>1000000)throw Error('Invalid statement');
 const canonical=JSON.stringify([input.applicationId,input.customerId,input.statement.start,input.statement.end,input.statement.opening,input.statement.closing,input.statement.tsv,input.extra.expenses,input.extra.debt]);
 const hash=Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,canonical).map(x=>('0'+(x&255).toString(16)).slice(-2)).join('');
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
 const t=journalSheet_(),rows=journalRows_(t),state=replayJournal_(rows),existing=rows.find(r=>r[0]===requestId);
 if(existing){const old=JSON.parse(existing[3]);if(existing[2]!=='assessment'||rActor_(existing)!==actor.email||old.hash!==hash)throw Error('Request ID conflict');return {duplicate:true,record:old};}
 const record=assessmentRecord_(state,input,actor.email,new Date().toISOString(),hash);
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
