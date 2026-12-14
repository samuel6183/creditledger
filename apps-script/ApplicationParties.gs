// Synthetic application parties. Reference contacts are not guarantors.
const GUARANTOR_STATEMENT_TYPES=['Guarantor 1 M-Pesa statement','Guarantor 2 M-Pesa statement'];
function applicationParties_(state,input){
 const a=state.applications.find(x=>x.id===input.applicationId);if(!a||a.status!=='PENDING')throw Error('Pending application required');
 if(a.parties)throw Error('Parties already recorded; audited correction workflow required');
 const c=state.customers.find(x=>x.id===a.customerId);
 if(!Array.isArray(input.parties)||input.parties.length!==2)throw Error('Two distinct contacts required');
 const result=input.parties.map((p,i)=>{
 const name=String(p.name||'').trim(),identity=String(p.identity||'').trim().toUpperCase(),phone=String(p.phone||'').trim();
 if(!name||name.length>100||/^[=+@-]/.test(name)||! /^[A-Z0-9]{5,20}$/.test(identity)||! /^\+?[0-9]{9,15}$/.test(phone)||identity===c.identity)throw Error('Valid distinct contact name, ID and phone required');
 if(p.consent!==true)throw Error('Record contact consent before saving');
 return {slot:i+1,name,identity,phone,role:a.asset?'Guarantor':'Reference contact',consent:true};
 });
 if(result[0].identity===result[1].identity)throw Error('Contacts must be distinct');
 return result;
}
function partyGate_(state,a,docs){
 if(!a.partyPolicy&&!a.parties)return;
 if(!a.parties||a.parties.length!==2)throw Error('Record both application contacts before approval or disbursement');
 if(a.asset){const matching=GUARANTOR_STATEMENT_TYPES.map(k=>docs.find(r=>r[1]===a.customerId&&r[2]===a.id&&r[3]===k));
 if(matching.some(x=>!x))throw Error('Upload separate M-Pesa statements for both guarantors before approval or disbursement');
 if(matching[0][9]===matching[1][9])throw Error('Guarantor statements must be distinct files');
 }
}
function requireApplicationParties_(state,id){
 const a=state.applications.find(x=>x.id===id);if(!a)throw Error('Application not found');
 let docs=[];if(a.asset&&(a.partyPolicy||a.parties)){const ctx=documentContext_();docs=documentRows_(ctx.t);}
 partyGate_(state,a,docs);
}
function testApplicationParties(){
 requireOwner_();let s=newSandbox(),n=0;const act=(a,i)=>{const r=sandboxAction(s,a,i);s=r.state;return r.result},check=v=>{if(!v)throw Error('Party check '+(n+1));n++},deny=f=>{let bad=false;try{f()}catch(e){bad=true}check(bad)};
 const c=act('customer',{name:'Synthetic'}),p=act('product',{name:'Asset',category:'asset',rate:12,periods:12,frequency:12,method:'flat'}),m=act('product',{name:'Micro',category:'microloan',rate:12,periods:12,frequency:12,method:'flat'});
 const a=act('apply',{customerId:c.id,productId:p.id,principal:100000,cost:120000,deposit:20000,description:'Synthetic',partyPolicy:1});
 const parties=[{name:'Demo one',identity:'DEMO111',phone:'0700000001',consent:true},{name:'Demo two',identity:'DEMO222',phone:'0700000002',consent:true}];
 deny(()=>partyGate_(s,a,[]));deny(()=>act('applicationParties',{applicationId:a.id,parties:[parties[0],parties[0]]}));
 act('applicationParties',{applicationId:a.id,parties});let current=s.applications[0];check(current.parties[0].role==='Guarantor');deny(()=>partyGate_(s,current,[]));
 const docs=GUARANTOR_STATEMENT_TYPES.map((k,i)=>['D'+i,c.id,a.id,k,'','','','','','hash'+i]);deny(()=>partyGate_(s,current,[docs[0]]));partyGate_(s,current,docs);check(true);
 deny(()=>partyGate_(s,current,[docs[0],[...docs[1].slice(0,9),'hash0']]));deny(()=>act('applicationParties',{applicationId:a.id,parties}));
 const b=act('apply',{customerId:c.id,productId:m.id,principal:100000,partyPolicy:1});act('applicationParties',{applicationId:b.id,parties});current=s.applications[1];check(current.parties[0].role==='Reference contact');partyGate_(s,current,[]);check(true);
 console.log('APPLICATION PARTY TESTS PASSED: '+n);return n;
}
