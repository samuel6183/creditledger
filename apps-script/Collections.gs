// Owner-only sandbox collections. Dates derive from journal commit timestamps in EAT.
function collectionDay_(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T/.test(value))return null;
 const ms=Date.parse(value);return Number.isFinite(ms)?new Date(ms+10800000).toISOString().slice(0,10):null;
}
function collectionDate_(day,period,frequency){
 const d=new Date(day+'T00:00:00Z');if(!Number.isFinite(d.getTime()))throw Error('Invalid start date');
 if(frequency===12){const anchor=d.getUTCDate();d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+period);const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();d.setUTCDate(Math.min(anchor,last));}
 else if(frequency===52||frequency===365)d.setUTCDate(d.getUTCDate()+period*(frequency===52?7:1));else throw Error('Invalid frequency');
 return d.toISOString().slice(0,10);
}
function collectionSnapshot_(state,rows,asOf){
 const starts=new Map();for(const r of rows)if(r[2]==='disburse'){const a=JSON.parse(r[3]);starts.set(a.id,collectionDay_(r[1] instanceof Date?r[1].toISOString():r[1]));}
 const out={asOf,loans:[],principal:0,arrears:0,par30:0,par60:0,par90:0,unknownPrincipal:0,unknownCount:0};
 for(const l of state.loans){if(l.status!=='ACTIVE')continue;
 const a=state.applications.find(x=>x.id===l.applicationId),p=a&&state.products.find(x=>x.id===a.productId),start=l.restructureStart||starts.get(l.applicationId);
 const principal=l.schedule.reduce((v,r)=>v+r.principalCents-r.paidPrincipal,0),contract=l.schedule.reduce((v,r)=>v+r.totalCents-r.paidPrincipal-r.paidInterest,0);
 out.principal+=principal;
 if(!start||!p||start>asOf){out.unknownPrincipal+=principal;out.unknownCount++;out.loans.push({id:l.id,customerId:l.customerId,principal,contract,dpd:null,arrears:null,nextDue:null,oldestDue:null});continue;}
 let arrears=0,oldestDue=null,nextDue=null,dueToday=0;
 for(const r of l.schedule){const date=collectionDate_(start,r.period,l.restructureFrequency||p.frequency),remaining=r.totalCents-r.paidPrincipal-r.paidInterest;if(remaining<=0)continue;if(date<asOf){arrears+=remaining;if(!oldestDue)oldestDue=date;}else{if(date===asOf)dueToday+=remaining;if(!nextDue)nextDue=date;}}
 const dpd=oldestDue?Math.round((Date.parse(asOf)-Date.parse(oldestDue))/86400000):0;
 out.arrears+=arrears;if(dpd>30)out.par30+=principal;if(dpd>60)out.par60+=principal;if(dpd>90)out.par90+=principal;
 out.loans.push({id:l.id,customerId:l.customerId,principal,contract,start,dpd,arrears,nextDue,oldestDue,dueToday});
 }
 out.loans.sort((a,b)=>(b.dpd??-1)-(a.dpd??-1));return out;
}
function getCollections(){
 const actor=actor_();if(!actor.owner)throw Error('Owner only');requirePermission_(actor,'loans.read');
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{const rows=journalRows_(journalSheet_());const state=replayJournal_(rows),day=collectionDay_(new Date().toISOString());return {...collectionSnapshot_(state,rows,day),followUps:followUpStatus_(state,day,rows)};}finally{lock.releaseLock();}
}
function testCollections(){
 requireOwner_();let n=0;const check=v=>{if(!v)throw Error('Collections check '+(n+1));n++};
 check(collectionDay_('2026-12-14T22:00:00Z')==='2026-12-15');check(collectionDate_('2024-01-31',1,12)==='2024-02-29');check(collectionDate_('2024-01-31',2,12)==='2024-03-31');check(collectionDate_('2026-01-01',1,52)==='2026-01-08');check(collectionDate_('2026-01-01',1,365)==='2026-01-02');
 let s=newSandbox();const act=(a,i)=>{const r=sandboxAction(s,a,i);s=r.state;return r.result};
 const c=act('customer',{name:'Synthetic'}),p=act('product',{name:'Demo',category:'microloan',rate:0,periods:3,frequency:12,method:'flat'}),a=act('apply',{customerId:c.id,productId:p.id,principal:300000});
 act('approve',{id:a.id});const l=act('disburse',{id:a.id});const rows=[['demo_001','2026-01-31T10:00:00Z','disburse',JSON.stringify({id:a.id})]];
 let r=collectionSnapshot_(s,rows,'2026-02-28');check(r.arrears===0&&r.loans[0].dueToday===100000);
 r=collectionSnapshot_(s,rows,'2026-03-01');check(r.arrears===100000&&r.loans[0].dpd===1);
 r=collectionSnapshot_(s,rows,'2026-03-30');check(r.loans[0].dpd===30&&r.par30===0);
 r=collectionSnapshot_(s,rows,'2026-03-31');check(r.par30===300000&&r.par60===0);
 act('repay',{loanId:l.id,amount:50000,reference:'DEMO-PART'});r=collectionSnapshot_(s,rows,'2026-04-01');check(r.arrears===150000&&r.principal===250000&&r.par30===250000);
 act('repay',{loanId:l.id,amount:50000,reference:'DEMO-NEXT'});r=collectionSnapshot_(s,rows,'2026-04-01');check(r.loans[0].dpd===1&&r.par30===0);
 r=collectionSnapshot_(s,[],'2026-04-01');check(r.unknownCount===1&&r.unknownPrincipal===200000);
 r=collectionSnapshot_(s,rows,'2026-07-01');check(r.par30===200000&&r.par60===200000&&r.par90===200000);
 act('repay',{loanId:l.id,amount:200000,reference:'DEMO-FINAL'});check(collectionSnapshot_(s,rows,'2026-07-01').loans.length===0);
 console.log('COLLECTIONS TESTS PASSED: '+n);return n;
}
