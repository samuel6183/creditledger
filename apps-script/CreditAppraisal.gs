// Read-only synthetic credit appraisal; never an approval or verified KYC.
function creditAppraisal_(state,applicationId,now,documents,events){
 const a=state.applications.find(x=>x.id===applicationId);if(!a)throw Error('Application not found');
 const c=state.customers.find(x=>x.id===a.customerId),p=state.products.find(x=>x.id===a.productId);
 if(!c||!p)throw Error('Missing customer or product');
 const schedule=quoteLoan(a.principal,p.rate,p.periods,p.frequency,p.method);
 const exposure=state.loans.filter(l=>l.customerId===c.id&&l.status==='ACTIVE').map(l=>({id:l.id,applicationId:l.applicationId,principalOutstanding:l.schedule.reduce((s,r)=>s+r.principalCents-r.paidPrincipal,0),contractOutstanding:l.schedule.reduce((s,r)=>s+r.totalCents-r.paidPrincipal-r.paidInterest,0)}));
 const total=exposure.reduce((s,l)=>s+l.principalOutstanding,0);
 const otherPending=state.applications.filter(x=>x.id!==a.id&&x.customerId===c.id&&['PENDING','APPROVED'].includes(x.status)).map(x=>({id:x.id,principal:x.principal,status:x.status}));
 let gate='Assessment passes indicative capacity checks';try{assessmentGate_(state,a.id,now)}catch(e){gate=e.message}
 const assessment=a.assessment||null;
 const docs=documents.filter(d=>d.customerId===c.id).map(d=>({id:d.id,category:d.category,loanId:d.loanId||'',uploaded:d.uploaded}));
 const warnings=['Synthetic development report only. Not a credit decision.','Document presence does not establish KYC, identity, ownership or valuation.','Confirm income classifications, external obligations, fees and insurance independently.','Customer-level documents are not proof of application-specific evidence.','Active and pending exposures require manual reconciliation to avoid double-counting obligations.'];
 if(!assessment)warnings.push('No saved affordability assessment');
 if(!docs.some(d=>['National ID','Passport'].includes(d.category)))warnings.push('No identity document registered');
 if(a.asset&&!docs.some(d=>d.category==='Valuation report'))warnings.push('No valuation report registered');
 if(otherPending.length)warnings.push('Other pending or approved applications exist');
 if(total)warnings.push('Outstanding internal loan exposure exists');
 if(assessment)warnings.push(...assessment.result.warnings);
 return {version:'1.0.0',generated:now,customer:{id:c.id,name:c.name},application:{id:a.id,status:a.status,principal:a.principal},product:{id:p.id,name:p.name,category:p.category,rate:p.rate,method:p.method,periods:p.periods,frequency:p.frequency},quotation:{interest:schedule.reduce((s,r)=>s+r.interestCents,0),total:schedule.reduce((s,r)=>s+r.totalCents,0),maxInstallment:Math.max(...schedule.map(r=>r.totalCents))},assessment,creditReviews:a.creditReviews||[],gate,exposure,totalOutstanding:total,otherPending,asset:a.asset||null,collateral:a.asset?collateralSummary_(state,a,now):null,documents:docs,events:events.filter(e=>e.reference===a.id),warnings:[...new Set(warnings)],recommendation:'Independent manual review required; no automated recommendation or approval'};
}
function getCreditAppraisal(applicationId){
 requireOwner_();if(!actor_().owner)throw Error('Owner only');
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
 const rows=journalRows_(journalSheet_()),state=replayJournal_(rows);
 const a=state.applications.find(x=>x.id===applicationId);if(!a)throw Error('Application not found');
 // Read only metadata; avoid exposing Drive URLs or raw identity documents.
 const db=SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('DATABASE_ID')),t=db.getSheetByName('Documents');
 let docs=[];if(t){if(JSON.stringify(t.getRange(1,1,1,10).getValues()[0])!==JSON.stringify(DOCUMENT_HEADERS))throw Error('Documents schema mismatch');docs=documentRows_(t).filter(r=>r[1]===a.customerId).map(r=>({id:r[0],customerId:r[1],loanId:r[2],category:r[3],uploaded:String(r[8])}));}
 let replay=newSandbox(),events=[];
 for(const row of rows){const next=sandboxAction(replay,row[2],JSON.parse(row[3]));if(['apply','assessment','creditReview','collateral','approve','disburse'].includes(row[2])){const reference=row[2]==='disburse'?next.result.applicationId:next.result.id;events.push({reference,action:row[2],time:String(row[1]),actor:rActor_(row)||'Unrecorded'});}replay=next.state;}
 return creditAppraisal_(state,applicationId,new Date().toISOString(),docs,events);
 }finally{lock.releaseLock();}
}
function testCreditAppraisal(){
 requireOwner_();let state=newSandbox(),count=0;const check=x=>{if(!x)throw Error('Appraisal assertion '+(count+1));count++};
 const act=(a,i)=>{const r=sandboxAction(state,a,i);state=r.state;return r.result};
 const c=act('customer',{name:'Fictional'}),p=act('product',{name:'Demo',category:'asset',rate:12,periods:12,frequency:12,method:'flat'}),a=act('apply',{customerId:c.id,productId:p.id,principal:100000,cost:120000,deposit:20000,description:'Demo asset'});
 const now='2026-04-01T00:00:00Z',docs=[{id:'D1',customerId:c.id,category:'National ID',uploaded:now},{id:'D2',customerId:'OTHER',category:'Passport'}];
 const report=creditAppraisal_(state,a.id,now,docs,[{reference:a.id,action:'apply',actor:'demo'}]);
 check(report.customer.id===c.id);check(report.quotation.total===112000);check(report.asset.deposit===20000);check(report.documents.length===1);check(report.assessment===null);check(report.warnings.includes('No valuation report registered'));check(report.events.length===1);check(report.totalOutstanding===0);
 act('approve',{id:a.id});act('disburse',{id:a.id});const after=creditAppraisal_(state,a.id,now,docs,[]);
 check(after.totalOutstanding===100000);check(after.exposure[0].contractOutstanding===112000);check(after.application.status==='DISBURSED');
 let denied=false;try{creditAppraisal_(state,'missing',now,[],[])}catch(e){denied=true}check(denied);
 console.log('CREDIT APPRAISAL TESTS PASSED: '+count);return count;
}
