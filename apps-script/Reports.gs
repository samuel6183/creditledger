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

 // Owner-only management reporting. One locked journal read; no writes.
 function managementReport_(rows,asOf){
 const state=newSandbox(),months=new Map(),staff=new Map(),seen=new Set();let undated=0;
 const blank=month=>({month,inflow:0,outflow:0,income:0,expenses:0,writeOff:0,profit:0,repayments:0,disbursements:0});
 for(const row of rows){const [id,raw,action,json]=row;if(!id||seen.has(id))throw Error('Invalid journal request ID');seen.add(id);const day=collectionDay_(raw instanceof Date?raw.toISOString():raw);if(day&&day>asOf)throw Error('Future journal date');const month=day?day.slice(0,7):'Unknown';if(!day)undated++;if(!months.has(month))months.set(month,blank(month));const m=months.get(month),before=state.ledger.length,input=JSON.parse(json),next=sandboxAction(state,action,input,true);
 const actor=rActor_(row)||'Unknown actor';if(!staff.has(actor))staff.set(actor,{actor,customers:0,applications:0,approvals:0,disbursements:0,repayments:0,feeReceipts:0,other:0});const t=staff.get(actor),key=({customer:'customers',apply:'applications',approve:'approvals',disburse:'disbursements',repay:'repayments',fee:'feeReceipts'})[action]||'other';t[key]++;
 if(action==='disburse')m.disbursements+=next.result.principal;
 for(const entry of state.ledger.slice(before)){let cash=0;for(const line of entry.lines){const n=line.credit-line.debit;if(line.account==='Cash'){cash-=n;}else if(line.account.endsWith('income (sandbox cash basis)')||line.account==='Written-off loan recovery income')m.income+=n;else if(line.account.startsWith('Operating expense: '))m.expenses-=n;else if(line.account==='Loan write-off expense')m.writeOff-=n;}m.inflow+=Math.max(0,cash);m.outflow+=Math.max(0,-cash);if(['repay','earlySettlement','reverseRepayment'].includes(action))m.repayments+=cash;}
 m.profit=m.income-m.expenses-m.writeOff;
 }
 const financial=financialReport_(state),c=collectionSnapshot_(state,rows,asOf),aging=['Current','1–30','31–60','61–90','91+','Unknown'].map(bucket=>({bucket,loans:0,principal:0,arrears:0}));
 for(const l of c.loans){const i=l.dpd===null?5:l.dpd===0?0:l.dpd<=30?1:l.dpd<=60?2:l.dpd<=90?3:4;aging[i].loans++;aging[i].principal+=l.principal;aging[i].arrears+=l.arrears||0;}
 const monthly=[...months.values()].sort((a,b)=>a.month.localeCompare(b.month));if(monthly.reduce((n,m)=>n+m.profit,0)!==financial.profit||monthly.reduce((n,m)=>n+m.inflow-m.outflow,0)!==financial.cash)throw Error('Management report does not reconcile to ledger');
 const dueToday=c.loans.reduce((n,l)=>n+(l.dueToday||0),0),known=c.principal-c.unknownPrincipal;
 return {financial,asOf,undated,monthly,staff:[...staff.values()],aging,portfolio:{active:c.loans.length,principal:c.principal,knownPrincipal:known,unknownPrincipal:c.unknownPrincipal,unknownCount:c.unknownCount,arrears:c.arrears,dueToday,par30:c.par30,par60:c.par60,par90:c.par90,par30Rate:known?100*c.par30/known:null,par60Rate:known?100*c.par60/known:null,par90Rate:known?100*c.par90/known:null},loans:c.loans};
 }
 function getManagementReport(){const actor=actor_();if(!actor.owner)throw Error('Owner only');requirePermission_(actor,'accounting.read');const lock=LockService.getScriptLock();lock.waitLock(30000);try{return managementReport_(journalRows_(journalSheet_()),collectionDay_(new Date().toISOString()));}finally{lock.releaseLock();}}
 function testManagementReport(){requireOwner_();const rows=[];let state=newSandbox(),n=0;const check=x=>{if(!x)throw Error('Management check '+(n+1));n++};const add=(action,input,date)=>{const r=sandboxAction(state,action,input,true);state=r.state;rows.push(['fixture_'+rows.length,date+'T10:00:00Z',action,JSON.stringify(input),'fixture@example.invalid']);return r.result;};
 add('capital',{amount:1000000,reference:'CAP',notes:'Synthetic capital'},'2026-01-01');const c=add('customer',{name:'Synthetic'},'2026-01-01'),p=add('product',{name:'Fixture',category:'microloan',rate:0,periods:3,frequency:12,method:'flat'},'2026-01-01'),a=add('apply',{customerId:c.id,productId:p.id,principal:300000},'2026-01-01');add('approve',{id:a.id},'2026-01-01');const l=add('disburse',{id:a.id},'2026-01-01');add('repay',{loanId:l.id,amount:50000,reference:'PAY'},'2026-02-01');add('expense',{amount:10000,reference:'EXP',notes:'Synthetic expense',category:'Rent'},'2026-02-01');const r=managementReport_(rows,'2026-04-01');
 check(r.portfolio.active===1);check(r.portfolio.principal===250000);check(r.portfolio.par30===250000);check(r.portfolio.par30Rate===100);check(r.aging[2].loans===1);check(r.monthly.length===2);check(r.monthly[0].disbursements===300000);check(r.monthly[1].repayments===50000);check(r.monthly[1].profit===-10000);check(r.financial.cash===740000);check(r.staff[0].customers===1&&r.staff[0].repayments===1);check(r.financial.debit===r.financial.credit);console.log('MANAGEMENT REPORT TESTS PASSED: '+n);return n;}
