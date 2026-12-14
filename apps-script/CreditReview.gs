// Synthetic evidence review only. Human observations, not an automated score.
function creditReviewRecord_(state,input,actor,now){
 const a=state.applications.find(x=>x.id===input.applicationId);
 if(!a||a.status!=='PENDING')throw Error('Pending application required');
 if(!a.assessment||input.assessmentHash!==a.assessment.hash||input.assessmentCreated!==a.assessment.created)throw Error('Assessment changed; reload appraisal');
 const allowed=['Further evidence required','Refer for independent review','Recommend reconsideration'];
 if(!allowed.includes(input.recommendation))throw Error('Invalid human recommendation');
 if(typeof input.notes!=='string'||input.notes.trim().length<5||input.notes.length>2000||/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(input.notes))throw Error('Enter 5–2000 characters of synthetic review notes');
 const statuses=['Not reviewed','Evidence incomplete','Reviewed by officer'];
 const checks={};for(const k of ['income','obligations','identity','documents','collateral','repaymentHistory']){const v=input.checks&&input.checks[k];if(!statuses.includes(v)&&!(k==='collateral'&&v==='Not applicable'&&!a.asset))throw Error('Invalid evidence status: '+k);checks[k]=v;}
 return {version:'1.0.0',applicationId:a.id,assessmentHash:a.assessment.hash,assessmentCreated:a.assessment.created,actor,created:now,checks,recommendation:input.recommendation,notes:input.notes.trim()};
}
function saveCreditReview(requestId,input){
 const actor=actor_();requirePermission_(actor,'applications.write');if(!input||input.synthetic!==true)throw Error('Owner-only synthetic review');
 if(typeof requestId!=='string'||!/^[a-zA-Z0-9_][a-zA-Z0-9_-]{7,79}$/.test(requestId))throw Error('Invalid request ID');
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{const t=journalSheet_(),rows=journalRows_(t),state=replayJournal_(rows);
 const old=rows.find(r=>r[0]===requestId);
 if(old){const r=JSON.parse(old[3]);if(old[2]!=='creditReview'||rActor_(old)!==actor.email||r.applicationId!==input.applicationId||r.assessmentHash!==input.assessmentHash||r.assessmentCreated!==input.assessmentCreated||r.notes!==String(input.notes).trim()||r.recommendation!==input.recommendation||Object.keys(r.checks).some(k=>r.checks[k]!==input.checks?.[k]))throw Error('Request ID conflict');return {duplicate:true,record:r};}
 const record=creditReviewRecord_(state,input,actor.email,new Date().toISOString());
 const next=journalCommand_(rows,requestId,'creditReview',record);
 t.appendRow([requestId,record.created,'creditReview',next.json,actor.email]);SpreadsheetApp.flush();return {duplicate:false,record};
 }finally{lock.releaseLock();}
}
function testCreditReview(){
 requireOwner_();let s=newSandbox(),n=0;const check=v=>{if(!v)throw Error('Review check '+(n+1));n++},deny=f=>{let rejected=false;try{f()}catch(e){rejected=true}check(rejected)},act=(a,i)=>{const r=sandboxAction(s,a,i);s=r.state;return r.result};
 const c=act('customer',{name:'Fictional'}),p=act('product',{name:'Demo',category:'microloan',rate:12,periods:12,frequency:12,method:'flat'}),a=act('apply',{customerId:c.id,productId:p.id,principal:10000}),now='2026-04-01T00:00:00Z';
 const input={applicationId:a.id,assessmentHash:'hash',assessmentCreated:now,recommendation:'Further evidence required',notes:'Fictional evidence needs review',checks:{income:'Not reviewed',obligations:'Not reviewed',identity:'Not reviewed',documents:'Not reviewed',collateral:'Not applicable',repaymentHistory:'Not reviewed'}};
 deny(()=>creditReviewRecord_(s,input,'owner',now));
 act('assessment',{applicationId:a.id,customerId:c.id,productId:p.id,requested:a.principal,hash:'hash',created:now});
 const r=creditReviewRecord_(s,input,'owner',now);check(r.actor==='owner');check(r.notes===input.notes);act('creditReview',r);check(s.applications[0].creditReviews.length===1);check(s.applications[0].status==='PENDING');
 deny(()=>creditReviewRecord_(s,{...input,assessmentHash:'wrong'},'owner',now));deny(()=>creditReviewRecord_(s,{...input,recommendation:'Automatic approval'},'owner',now));deny(()=>creditReviewRecord_(s,{...input,notes:''},'owner',now));deny(()=>creditReviewRecord_(s,{...input,checks:{...input.checks,income:'Verified automatically'}},'owner',now));
 act('creditReview',r);check(s.applications[0].creditReviews.length===2);
 act('approve',{id:a.id});deny(()=>creditReviewRecord_(s,input,'owner',now));
 console.log('CREDIT REVIEW TESTS PASSED: '+n);return n;
}
