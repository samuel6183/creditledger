/** Pure validation helpers; no spreadsheet writes or authorization decisions. */
function clAgeOn(dob, asOf) {
  const parse = s => {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Error('Expected YYYY-MM-DD');
    const d = new Date(s+'T00:00:00Z');
    if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0,10)!==s) throw new Error('Invalid date');
    return s;
  };
  dob=parse(dob); asOf=parse(asOf);
  if(dob>asOf) throw new Error('Future birth date');
  return Number(asOf.slice(0,4))-Number(dob.slice(0,4))-(asOf.slice(5)<dob.slice(5)?1:0);
}
function clCheckAge(dob, asOf) {
  const age=clAgeOn(dob,asOf);
  return age>=20 && age<=70;
}
function clCheckProduct(code, amountMinor, salaryCapMinor) {
  if(!Number.isSafeInteger(amountMinor)||amountMinor<=0) return false;
  if(code==='MICRO') return amountMinor<3000000;
  if(code==='MSME') return amountMinor>=3000000&&amountMinor<=10000000;
  if(code==='SALARY') return Number.isSafeInteger(salaryCapMinor)&&salaryCapMinor>0&&amountMinor<=salaryCapMinor;
  return false;
}
function clAffordability(income, nonDebtExpenses, debt, instalment, dtiLimit, bufferRatio) {
  if(![income,nonDebtExpenses,debt,instalment].every(x=>Number.isSafeInteger(x)&&x>=0)||income===0) throw new Error('Invalid money inputs');
  if(![dtiLimit,bufferRatio].every(x=>Number.isFinite(x)&&x>=0&&x<=1)) throw new Error('Invalid policy');
  if(!Number.isSafeInteger(debt+instalment)||!Number.isSafeInteger(nonDebtExpenses+debt+instalment)) throw new Error('Money overflow');
  const maxNew=Math.max(0,Math.floor(Math.min(income*dtiLimit-debt,income-nonDebtExpenses-debt-income*bufferRatio)));
  return {currentDti:debt/income,projectedDti:(debt+instalment)/income,remainingIncome:income-nonDebtExpenses-debt-instalment,maxNewInstalment:maxNew,passes:instalment<=maxNew&&(debt+instalment)/income<=dtiLimit&&income-nonDebtExpenses-debt-instalment>=income*bufferRatio};
}
function clPar(loans, thresholds) {
  thresholds=thresholds||[1,7,14,30,60,90,180,365];
  if(!thresholds.every(x=>Number.isSafeInteger(x)&&x>=1)) throw new Error('Invalid thresholds');
  let total=0; const amounts={};
  thresholds.forEach(x=>amounts[x]=0);
  loans.forEach(l=>{
    if(!Number.isSafeInteger(l.outstandingPrincipalMinor)||l.outstandingPrincipalMinor<0||!Number.isSafeInteger(l.dpd)||l.dpd<0) throw new Error('Invalid portfolio record');
    if(l.status!=='ACTIVE'&&l.status!=='OVERDUE') return;
    total+=l.outstandingPrincipalMinor;
    if(!Number.isSafeInteger(total)) throw new Error('Money overflow');
    thresholds.forEach(x=>{if(l.dpd>=x) amounts[x]+=l.outstandingPrincipalMinor;});
  });
  const rates={};thresholds.forEach(x=>rates[x]=total?100*amounts[x]/total:null);
  return {total,amounts,rates};
}
function clRunRuleTests() {
  let count=0;
  const assert=(ok,msg)=>{if(!ok)throw new Error(msg);count++;};
  assert(!clCheckAge('2006-12-14','2026-12-13'),'19 rejected');
  assert(clCheckAge('2006-12-13','2026-12-13'),'20 accepted');
  assert(clCheckAge('1956-12-13','2026-12-13'),'70 accepted');
  assert(!clCheckAge('1955-12-13','2026-12-13'),'71 rejected');
  assert(clCheckProduct('MICRO',2999999),'micro upper boundary');
  assert(!clCheckProduct('MICRO',3000000),'micro cap');
  assert(clCheckProduct('MSME',3000000),'MSME floor');
  assert(clCheckProduct('MSME',10000000),'MSME cap');
  assert(!clCheckProduct('MSME',10000001),'MSME exceeds cap');
  assert(!clCheckProduct('SALARY',10000),'salary requires configured cap');
  const a=clAffordability(8500000,3500000,2800000,1000000,.4,.1);
  assert(a.maxNewInstalment===600000&&!a.passes,'debt burden');
  const p=clPar([{status:'ACTIVE',outstandingPrincipalMinor:4500000,dpd:37},{status:'ACTIVE',outstandingPrincipalMinor:5500000,dpd:0}]);
  assert(p.rates[30]===45&&p.rates[60]===0,'PAR cumulative');
  assert(clPar([]).rates[30]===null,'empty portfolio not zero risk');
  return {passed:count};
}
