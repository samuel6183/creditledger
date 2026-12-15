const TABLES = {
 Customers:['customer_id','display_name','status','created_at'],
 Products:['product_id','name','category','annual_rate_pct','method','frequency','status'],
 Applications:['application_id','customer_id','product_id','requested_cents','status'],
 Loans:['loan_id','customer_id','product_id','principal_cents','start_date','status'],
 Assets:['asset_id','loan_id','description','purchase_cost_cents','deposit_cents','status'],
 Schedule:['loan_id','period','due_date','principal_cents','interest_cents','total_cents'],
 Payments:['payment_id','loan_id','date','amount_cents','external_reference'],
 Ledger:['journal_id','date','account','debit_cents','credit_cents','reference'],
 Audit:['event_id','timestamp','actor','action','reference'],
 Configuration:['key','value']
};
function setupDevelopment() {
 requireOwner_();
 const p=PropertiesService.getScriptProperties();
 const id=storageEnvironment_().db;
 if(!id) throw Error('Set DATABASE_ID in Script Properties first');
 const s=SpreadsheetApp.openById(id);
 const lock=LockService.getScriptLock(); lock.waitLock(30000);
 try {
 Object.keys(TABLES).forEach(name=>{
 const tab=s.getSheetByName(name)||s.insertSheet(name);
 const headers=TABLES[name];
 if(tab.getLastRow()===0){tab.getRange(1,1,1,headers.length).setValues([headers]);tab.setFrozenRows(1);}
 else if(JSON.stringify(tab.getRange(1,1,1,headers.length).getValues()[0])!==JSON.stringify(headers))throw Error('Schema mismatch: '+name);
 });
 } finally {lock.releaseLock();}
}
function quoteLoan(principalCents, annualRatePct, periods, periodsPerYear, method) {
 if(!Number.isSafeInteger(principalCents)||principalCents<=0||principalCents>100000000000||!Number.isFinite(annualRatePct)||annualRatePct<0||annualRatePct>100||!Number.isInteger(periods)||periods<1||periods>1200||![12,52,365].includes(periodsPerYear)||!['flat','reducing'].includes(method))throw Error('Invalid terms');
 const rate=annualRatePct/100/periodsPerYear;
 const payment=rate===0?principalCents/periods:principalCents*rate/(-Math.expm1(-periods*Math.log1p(rate)));
 let balance=principalCents, rows=[];
 for(let i=1;i<=periods;i++){
 const interest=Math.round((method==='flat'?principalCents:balance)*rate);
 const principal=i===periods?balance:Math.min(balance,Math.max(0,Math.round(method==='flat'?principalCents/periods:payment-interest)));
 balance-=principal;
 rows.push({period:i,principalCents:principal,interestCents:interest,totalCents:principal+interest,balanceCents:balance});
 }
 return rows;
}
function testQuote(){
 for(const method of ['flat','reducing'])for(const rate of [0,12,24]){
 const rows=quoteLoan(12500000,rate,12,12,method);
 if(rows.reduce((s,r)=>s+r.principalCents,0)!==12500000||rows[11].balanceCents!==0)throw Error('Principal conservation failed');
 }
 const flat=quoteLoan(100000,12,12,12,'flat');
 if(flat.reduce((s,r)=>s+r.interestCents,0)!==12000)throw Error('Flat interest failed');
 return 'All seven checks passed';
}
function doGet(e){
 if(e&&e.parameter&&(e.parameter.code||e.parameter.error))return oauthPage_(true);
 if(e&&e.parameter&&e.parameter.oauth==='test')return oauthPage_(false);
 if(e&&e.parameter&&e.parameter.identity==='test')return identityPage_();
 if(!(e&&e.parameter&&e.parameter.employee==='1'))actor_();
 const template=HtmlService.createTemplateFromFile('Index');template.employeeMode=!!(e&&e.parameter&&e.parameter.employee==='1');return template.evaluate().setTitle('CreditLedger | Development');
}
