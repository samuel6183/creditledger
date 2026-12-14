// Development reporting: journal-derived, cash basis, not statutory financial statements.
function financialReport_(state){
 const accounts=new Map(),cashbook=[];let debit=0,credit=0,cash=0,unbalanced=0;
 for(const j of state.ledger){let jd=0,jc=0,cin=0,cout=0;for(const l of j.lines){
 const a=accounts.get(l.account)||{account:l.account,debit:0,credit:0};a.debit+=l.debit;a.credit+=l.credit;accounts.set(l.account,a);
 jd+=l.debit;jc+=l.credit;if(l.account==='Cash'){cin+=l.debit;cout+=l.credit;}}
 debit+=jd;credit+=jc;if(jd!==jc)unbalanced++;if(cin||cout){cash+=cin-cout;cashbook.push({reference:j.ref,inflow:cin,outflow:cout,balance:cash});}}
 const trial=[...accounts.values()].map(a=>({...a,debitBalance:Math.max(0,a.debit-a.credit),creditBalance:Math.max(0,a.credit-a.debit)}));
 const net=name=>{const a=accounts.get(name);return a?a.debit-a.credit:0;};
 const interest=-net('Interest income (sandbox cash basis)'),registration=-net('Registration fee income (sandbox cash basis)'),processing=-net('Processing fee income (sandbox cash basis)');
 const principal=net('Loan principal receivable'),portfolio=state.loans.filter(l=>!l.writeOff).reduce((v,l)=>v+l.schedule.reduce((n,r)=>n+r.principalCents-r.paidPrincipal,0),0);
 const recoveryIncome=-net('Written-off loan recovery income'),writeOffExpense=net('Loan write-off expense'),penaltyIncome=-net('Penalty income (sandbox cash basis)'),income=interest+registration+processing+recoveryIncome+penaltyIncome,known=['Cash','Loan principal receivable','Interest income (sandbox cash basis)','Registration fee income (sandbox cash basis)','Processing fee income (sandbox cash basis)'];
 const capital=-net('Owner capital'),expenseBreakdown=trial.filter(x=>EXPENSE_CATEGORIES.some(c=>x.account==='Operating expense: '+c)).map(x=>({category:x.account.slice(19),amount:x.debit-x.credit})),expenses=expenseBreakdown.reduce((v,x)=>v+x.amount,0),profit=income-expenses-writeOffExpense;known.push('Penalty income (sandbox cash basis)','Loan write-off expense','Written-off loan recovery income','Owner capital',...EXPENSE_CATEGORIES.map(c=>'Operating expense: '+c));
 return {penaltyIncome,penaltyOutstanding:state.loans.reduce((v,l)=>v+penaltyBalance_(l),0),writeOffExpense,recoveryIncome,capital,expenses,profit,expenseBreakdown,equityDifference:cash+principal-capital-profit,financeEntries:state.financeEntries||[],trial,cashbook,debit,credit,unbalanced,cash,principal,portfolio,principalDifference:principal-portfolio,interest,registration,processing,income,netAssets:cash+principal,unknownAccounts:trial.filter(x=>!known.includes(x.account)).map(x=>x.account),feeDifference:registration+processing-(state.fees||[]).reduce((v,f)=>v+f.amount,0)};
}
function getFinancialReport(){
 const actor=actor_();requirePermission_(actor,'accounting.read');if(!actor.owner)throw Error('Owner only');
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{return financialReport_(replayJournal_(journalRows_(journalSheet_())));}finally{lock.releaseLock();}
}
function testFinancialReport(){
 requireOwner_();let s=newSandbox(),n=0;const check=v=>{if(!v)throw Error('Report check '+(n+1));n++},act=(a,i)=>{const r=sandboxAction(s,a,i);s=r.state;return r.result};
 let r=financialReport_(s);check(r.debit===0&&r.cash===0);
 const c=act('customer',{name:'Synthetic',feePolicy:1});act('fee',{kind:'registration',targetId:c.id,reference:'REG-REPORT'});
 const p=act('product',{name:'Synthetic product',category:'microloan',rate:12,periods:12,frequency:12,method:'flat'}),a=act('apply',{customerId:c.id,productId:p.id,principal:1000000,feePolicy:1});act('approve',{id:a.id});const l=act('disburse',{id:a.id,deductProcessing:1});
 r=financialReport_(s);check(r.cash===-910000);check(r.principal===1000000&&r.principalDifference===0);check(r.registration===50000&&r.processing===40000);check(r.debit===r.credit&&r.unbalanced===0);check(r.feeDifference===0);check(r.netAssets===r.income);
 act('repay',{loanId:l.id,amount:1120000,reference:'REPORT-FINAL'});r=financialReport_(s);check(r.principal===0&&r.portfolio===0);check(r.interest===120000&&r.income===210000);check(r.cash===210000&&r.cashbook.length===3);check(r.unknownAccounts.length===0);
 s.ledger.push({ref:'BAD',lines:[{account:'Unknown',debit:1,credit:0}]});r=financialReport_(s);check(r.unbalanced===1&&r.unknownAccounts.length===1);
 console.log('FINANCIAL REPORT TESTS PASSED: '+n);return n;
}
