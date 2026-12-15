// Run from Apps Script editor on the owner-only fictional development deployment.
// All regression and workload fixtures are in memory; no database or Drive writes.
function testCreditLedgerRelease(){
 requireOwner_();
 const suites=[testQuote,testAccessControl,testDocumentValidation,testMpesaAnalysis,testAffordability,testApplicationAssessment,testCreditAppraisal,testCreditReview,testCollateral,testFeesV2,testDeductedFees,testRegistrationGate,testCollections,testFollowUps,testFinancialReport,testCustomerWorkspace,testApplicationParties,testApprovalRouting,testApprovalCorrections,testLoanRejection,testReleaseControls,testJournal,testCapitalExpenses,testEarlySettlement,testRestructuring,testWriteOff,testPenaltyManagement,testEnvironmentIsolation,testPaymentReversal];
 const results=[];for(const fn of suites){const start=Date.now();try{results.push({suite:fn.name,passed:true,result:fn(),ms:Date.now()-start});}catch(e){results.push({suite:fn.name,passed:false,error:String(e.message||e),ms:Date.now()-start});}}
 console.log(JSON.stringify(results));if(results.some(x=>!x.passed))throw Error('Release regression failed; see execution log');
 return {passed:results.length,total:results.length,results};
}
function benchmarkCreditLedger(){
 requireOwner_();const results=[];
 for(const size of [100,250,500]){
 const rows=[];let s=newSandbox();
 const append=(action,input)=>{const result=sandboxAction(s,action,input,true);s=result.state;rows.push(['bench_'+String(rows.length+1).padStart(8,'0'),'2026-01-01T09:00:00Z',action,JSON.stringify(input),'fixture@example.invalid']);return result.result};
 const p=append('product',{name:'Benchmark fictional product',category:'microloan',rate:12,periods:12,frequency:12,method:'flat'});
 for(let i=1;i<=size;i++){const c=append('customer',{name:'Synthetic '+i});const a=append('apply',{customerId:c.id,productId:p.id,principal:1200000});append('approve',{id:a.id});const l=append('disburse',{id:a.id});for(let j=1;j<=6;j++)append('repay',{loanId:l.id,amount:l.schedule[j-1].totalCents,reference:'BENCH-'+i+'-'+j});}
 const start=Date.now(),replayed=replayJournal_(rows),replayMs=Date.now()-start;
 const reportStart=Date.now(),report=financialReport_(replayed),reportMs=Date.now()-reportStart;
 if(replayed.loans.length!==size||replayed.payments.length!==size*6||report.debit!==report.credit||report.principalDifference!==0||report.unbalanced!==0||report.equityDifference!==0||report.feeDifference!==0||report.unknownAccounts.length!==0)throw Error('Benchmark financial invariant failed');
 results.push({loans:size,payments:replayed.payments.length,journalRows:rows.length,replayMs,reportMs,serializedStateCharacters:JSON.stringify(replayed).length});
 }
 console.log(JSON.stringify(results));return results;
}

 // Pure capacity fixture: 1,000 customers, 500 active loans, 10,000 journal commands.
 // No sheet writes, no live employee traffic, no production approvals.
 function benchmarkCreditLedgerCapacity(){
 requireOwner_();if(storageEnvironment_().mode!=='TEST')throw Error('TEST environment required');
 const started=Date.now(),rows=[];let state=newSandbox();
 const append=(action,input)=>{const next=sandboxAction(state,action,input,true);state=next.state;rows.push(['capacity_'+String(rows.length+1).padStart(8,'0'),'2026-01-01T09:00:00Z',action,JSON.stringify(input),'fixture@example.invalid']);return next.result;};
 append('capital',{amount:1000000000,reference:'CAPACITY-CAPITAL',notes:'Synthetic opening capital for capacity benchmark'});
 const product=append('product',{name:'Capacity fixture',category:'microloan',rate:12,periods:24,frequency:12,method:'flat'});
 for(let i=0;i<1000;i++)append('customer',{name:'Synthetic customer '+(i+1)});
 for(let i=0;i<500;i++){const a=append('apply',{customerId:'C'+(i+1),productId:product.id,principal:1200000});append('approve',{id:a.id});append('disburse',{id:a.id});}
 let payments=0;while(rows.length<10000){const l=state.loans[payments%500];append('repay',{loanId:l.id,amount:l.schedule[Math.floor(payments/500)].totalCents,reference:'CAPACITY-PAY-'+payments});payments++;}
 const fixtureMs=Date.now()-started,beginReplay=Date.now(),replayed=replayJournal_(rows),replayMs=Date.now()-beginReplay;
 const reportStart=Date.now(),report=financialReport_(replayed),reportMs=Date.now()-reportStart;
 const check=(ok,label)=>{if(!ok)throw Error('Capacity invariant: '+label);return label;};
 const passed=[check(replayed.customers.length===1000,'customer count'),check(replayed.loans.length===500&&replayed.loans.every(l=>l.status==='ACTIVE'),'active loans'),check(rows.length===10000,'journal count'),check(replayed.payments.length===payments,'payment count'),check(report.debit===report.credit&&report.unbalanced===0,'balanced ledger'),check(report.principalDifference===0&&report.equityDifference===0&&report.feeDifference===0,'financial reconciliation'),check(report.unknownAccounts.length===0,'known accounts'),check(JSON.stringify(state)===JSON.stringify(replayed),'deterministic replay')];
 const last=rows[rows.length-1],input=JSON.parse(last[3]),retryStart=Date.now(),retry=journalCommand_(rows,last[0],last[2],input),retryMs=Date.now()-retryStart;
 passed.push(check(retry.duplicate&&retry.state.payments.length===payments,'idempotent retry'));
 const deny=(fn,label)=>{let rejected=false;try{fn()}catch(e){rejected=true}passed.push(check(rejected,label));};
 deny(()=>journalCommand_(rows,last[0],last[2],{...input,amount:1}),'conflicting request rejected');
 deny(()=>sandboxAction(replayed,'repay',input),'duplicate payment reference rejected');
 deny(()=>sandboxAction(replayed,'disburse',{id:'A1'}),'duplicate disbursement rejected');
 deny(()=>replayJournal_(rows.concat([last])),'duplicate journal row rejected');
 const result={customers:1000,activeLoans:500,journalRows:rows.length,payments,fixtureMs,replayMs,reportMs,retryMs,serializedStateCharacters:JSON.stringify(replayed).length,passed:passed.length,checks:passed,scope:'In-memory only; not a concurrent RPC or Sheets latency test'};
 console.log('CAPACITY RESULT: '+JSON.stringify(result));return result;
 }
