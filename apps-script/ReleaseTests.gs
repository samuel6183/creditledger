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
