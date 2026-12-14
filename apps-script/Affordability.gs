// Synthetic development only. No approval, disbursement or production credit decision.
const AFFORDABILITY_VERSION='1.0.0';
function affordabilityCalculate_(analysis,product,policy,extra){
 const integer=(n,max)=>Number.isSafeInteger(n)&&n>=0&&n<=max;
 if(!policy||!integer(policy.dti,100)||!integer(policy.buffer,100)||!integer(policy.stress,100)||policy.dti===0||policy.stress===100)throw Error('Invalid policy');
 if(!extra||!integer(extra.expenses,100000000000)||!integer(extra.debt,100000000000))throw Error('Invalid additional monthly obligations');
 const start=analysis.start,end=analysis.end;
 const last=new Date(Date.UTC(Number(end.slice(0,4)),Number(end.slice(5,7)),0)).getUTCDate();
 if(start.slice(8)!=='01'||Number(end.slice(8))!==last||analysis.monthly.length<3)throw Error('At least three complete calendar months required');
 const months=analysis.monthly.length;
 const income=Math.floor(analysis.totals.income/months);
 // Treat all outgoing transfers and unknown withdrawals as expenses until verified.
 const expense=Math.ceil((analysis.totals.outflow-analysis.totals.loanRepayments)/months)+extra.expenses;
 const debt=Math.ceil(analysis.totals.loanRepayments/months)+extra.debt;
 const cap=i=>Math.max(0,Math.min(Math.floor(i*policy.dti/100)-debt,i-expense-debt-Math.ceil(i*policy.buffer/100)));
 const stressedIncome=Math.floor(income*(100-policy.stress)/100),base=cap(income),stress=cap(stressedIncome);
 const monthlyCap=Math.min(base,stress);
 const frequency=product.frequency;
 const periodCap=Math.floor(monthlyCap*12/frequency);
 // Reuse actual schedule, including rounding and final installment.
 const fits=p=>p===0||quoteLoan(p,product.rate,product.periods,frequency,product.method).every(r=>r.totalCents<=periodCap);
 // Conservative closed-form upper bound plus a rounding allowance. Validate actual schedule.
 const rate=product.rate/100/frequency,n=product.periods;
 const factor=product.method==='flat'?n/(1+n*rate):rate===0?n:-Math.expm1(-n*Math.log1p(rate))/rate;
 let candidate=Math.min(100000000000,Math.max(0,Math.floor(periodCap*factor)));
 // Installment rounding can make feasibility nonmonotonic. Search downward in bounded steps;
 // fall back to zero rather than return an unverified amount.
 let attempts=0;
 while(candidate>0&&!fits(candidate)&&attempts++<100){candidate=Math.max(0,candidate-Math.max(1,Math.ceil(n/2),Math.ceil(candidate/10000)));}
 if(!fits(candidate))candidate=0;
 const warnings=['Synthetic data only; no lending decision','Income classifications and external obligations must be verified','Fees and insurance are not included','Indicative conservative principal, not an exact mathematical maximum','Statement reconciliation does not establish authenticity'];
 if(months<6)warnings.push('Less than six complete months');
 if(analysis.totals.unclassifiedIn||analysis.totals.unclassifiedOut)warnings.push('Unclassified transactions require review');
 return {version:AFFORDABILITY_VERSION,months,income,expense,debt,disposable:income-expense-debt,dti:income?debt/income:null,stressedIncome,base,stress,monthlyCap,periodCap,principal:candidate,policy,productId:product.id,status:'REVIEW_REQUIRED',warnings};
}
function assessMpesaAffordability(input){
 requirePermission_(actor_(),'applications.write');if(!input||input.synthetic!==true)throw Error('Owner-only synthetic assessment');
 const state=loadSandboxState();
 if(!state.customers.some(c=>c.id===input.customerId))throw Error('Customer not found');
 const product=state.products.find(p=>p.id===input.productId);if(!product)throw Error('Product not found');
 const analysis=mpesaAnalyze_(input.statement);
 return {...affordabilityCalculate_(analysis,product,input.policy,input.extra),customerId:input.customerId};
}
function testAffordability(){
 requireOwner_();
 const a={start:'2026-01-01',end:'2026-03-31',monthly:[1,2,3],totals:{income:18000000,outflow:10500000,loanRepayments:1500000,unclassifiedIn:0,unclassifiedOut:0}};
 const p={id:'P1',rate:18,periods:12,frequency:12,method:'reducing'},policy={dti:40,buffer:20,stress:20},extra={expenses:0,debt:0};
 let n=0;const check=v=>{if(!v)throw Error('Affordability assertion '+(n+1));n++;};
 const r=affordabilityCalculate_(a,p,policy,extra);
 check(r.income===6000000);check(r.expense===3000000);check(r.debt===500000);check(r.base===1300000);check(r.stress===340000);check(r.monthlyCap===340000);check(r.principal>0);
 check(quoteLoan(r.principal,p.rate,p.periods,p.frequency,p.method).every(x=>x.totalCents<=r.periodCap));
 const flat=affordabilityCalculate_(a,{...p,method:'flat'},policy,extra);check(flat.principal>0&&flat.principal<r.principal);
 check(affordabilityCalculate_(a,p,policy,{expenses:0,debt:3000000}).principal===0);
 const weekly=affordabilityCalculate_(a,{...p,frequency:52},policy,extra);check(weekly.periodCap===Math.floor(340000*12/52));
 for(const bad of [{...a,start:'2026-01-02'},{...a,end:'2026-03-30'},{...a,monthly:[1,2]}]){let rejected=false;try{affordabilityCalculate_(bad,p,policy,extra)}catch(e){rejected=true}check(rejected);}
 console.log('AFFORDABILITY TESTS PASSED: '+n);return n;
}
