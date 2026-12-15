// Synthetic customer onboarding and account lookup.
function customerProfile_(state,input){
 const name=String(input.name||'').trim(),identity=String(input.identity||'').trim().toUpperCase(),phone=String(input.phone||'').trim();
 if(!name||name.length>100||/^[=+@-]/.test(name)||! /^[A-Z0-9]{5,20}$/.test(identity)||! /^\+?[0-9]{9,15}$/.test(phone))throw Error('Valid name, ID/passport and phone required');
 if(state.customers.some(c=>c.id!==input.id&&c.customerStatus!=='DELETED'&&c.identity===identity))throw Error('Identity already registered');
 const out={name,identity,phone};
 const prior=state.customers.find(c=>c.id===input.id)||{};
 for(const k of ['dateOfBirth','gender','businessType'])if(input[k]!==undefined){const v=String(input[k]||'').trim();if(k==='dateOfBirth'&&v){if(!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v||v<'1900-01-01')throw Error('Invalid date of birth');}if(k==='gender'&&!['','Female','Male','Other','Prefer not to say'].includes(v))throw Error('Invalid gender');if(v.length>150)throw Error('Profile field too long');out[k]=v;}

 for(const k of ['email','address','occupation','employer','nextOfKin','nextOfKinPhone']){const v=String(input[k]===undefined?prior[k]||'':input[k]||'').trim();if(v.length>150)throw Error('Profile field too long');out[k]=v;}
 if(out.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(out.email))throw Error('Invalid email');
 if(out.nextOfKinPhone&&!/^\+?[0-9]{9,15}$/.test(out.nextOfKinPhone))throw Error('Invalid next of kin phone');
 if(input.homeAddress!==undefined||input.businessAddress!==undefined||input.kinContacts!==undefined){for(const k of ['homeAddress','businessAddress']){const v=String(input[k]||'').trim();if(v.length>250)throw Error('Address too long');out[k]=v;}out.kinContacts=kinContacts_(input.kinContacts||[],phone);}
 return out;
}
function testCustomerWorkspace(){
 requireOwner_();let s=newSandbox(),n=0;const check=v=>{if(!v)throw Error('Workspace check '+(n+1));n++},act=(a,i)=>{const r=sandboxAction(s,a,i);s=r.state;return r.result},deny=f=>{let bad=false;try{f()}catch(e){bad=true}check(bad)};
 const v={name:'Synthetic One',identity:'DEMO12345',phone:'0700000000',profileVersion:1};
 const c=act('customer',v);check(c.identity==='DEMO12345');check(c.phone==='0700000000');deny(()=>act('customer',v));deny(()=>act('customer',{...v,identity:''}));
 const old=act('customer',{name:'Legacy'});check(!old.identity);act('customerProfile',{...v,id:old.id,identity:'DEMO12346'});check(s.customers[1].identity==='DEMO12346');deny(()=>act('customerProfile',{...v,id:old.id}));
 check(s.ledger.length===0);check(s.audit.length===3);console.log('CUSTOMER WORKSPACE TESTS PASSED: '+n);return n;
}

function kinContacts_(rows,borrowerPhone){if(!Array.isArray(rows)||rows.length>4)throw Error('Up to four next-of-kin contacts allowed');const seen=new Set(),slots=new Set();return rows.map(r=>{const name=String(r.name||'').trim(),phone=String(r.phone||'').trim(),relation=String(r.relation||'').trim(),slot=r.slot;const normal=v=>String(v).replace(/^\+?254/,'0');if(!Number.isInteger(slot)||slot<1||slot>4||slots.has(slot)||!name||name.length>100||!relation||relation.length>80||!/^\+?[0-9]{9,15}$/.test(phone)||normal(phone)===normal(borrowerPhone)||seen.has(normal(phone))||r.consent!==true)throw Error('Each contact needs a distinct phone, name, relationship and recorded consent');slots.add(slot);seen.add(normal(phone));return {slot,name,phone,relation,consent:true};});}
function testKinContacts(){requireOwner_();let n=0;const check=x=>{if(!x)throw Error('Kin check '+(n+1));n++},deny=f=>{let b=false;try{f()}catch(e){b=true}check(b)},r={slot:1,name:'Fictional contact',phone:'0700000001',relation:'Sibling',consent:true};check(kinContacts_([r],'0700000000')[0].relation==='Sibling');check(kinContacts_([],'').length===0);deny(()=>kinContacts_([{...r,consent:false}],'0700000000'));deny(()=>kinContacts_([r,{...r,slot:2}],'0700000000'));deny(()=>kinContacts_([r],'0700000001'));deny(()=>kinContacts_([{...r,slot:5}],'0700000000'));console.log('NEXT OF KIN TESTS PASSED: '+n);return n;}

function testBorrowerDetails(){requireOwner_();const x={name:'Fictional borrower',identity:'DEMO12345',phone:'0700000000',dateOfBirth:'1990-02-28',gender:'Female',businessType:'Retail',homeAddress:'Demo home',businessAddress:'Demo shop',kinContacts:[]},state={customers:[]};let n=0;const check=v=>{if(!v)throw Error('Borrower detail check '+(n+1));n++},deny=v=>{let b=false;try{customerProfile_(state,{...x,...v})}catch(e){b=true}check(b)},p=customerProfile_(state,x);check(p.dateOfBirth===x.dateOfBirth);check(p.gender==='Female');check(p.businessType==='Retail');check(p.homeAddress==='Demo home'&&p.businessAddress==='Demo shop');deny({dateOfBirth:'1990-02-30'});deny({gender:'invalid'});deny({businessType:'x'.repeat(151)});check(customerProfile_({customers:[{...p,id:'C1',nextOfKin:'Legacy contact'}]},{...x,id:'C1'}).nextOfKin==='Legacy contact');console.log('BORROWER DETAILS TESTS PASSED: '+n);return n;}

 // Logical deletion: retain original journal and customer IDs.
 function customerStatus_(state,input,documents=[]){
 const c=state.customers.find(x=>x.id===input.id),status=input.status;
 if(!c||!['DELETED','ARCHIVED','ACTIVE'].includes(status)||typeof input.reason!=='string'||input.reason.trim().length<5||input.reason.length>500||input.confirm!==c.id)throw Error('Customer, reason and confirmed customer ID required');
 if((c.customerStatus||'ACTIVE')===status)throw Error('Customer already has this status');
 const apps=state.applications.filter(a=>a.customerId===c.id),loans=state.loans.filter(l=>l.customerId===c.id),fees=(state.fees||[]).filter(x=>x.customerId===c.id);
 if(status!=='ACTIVE'&&(loans.some(l=>l.status==='ACTIVE')||apps.some(a=>['PENDING','APPROVED'].includes(a.status))))throw Error('Resolve active loans and pending applications first');
 if(status==='DELETED'&&(apps.length||loans.length||fees.length||documents.some(r=>r[1]===c.id)))throw Error('Linked records exist; archive instead');
 if(status==='ACTIVE'&&state.customers.some(x=>x.id!==c.id&&x.customerStatus!=='DELETED'&&c.identity&&x.identity===c.identity))throw Error('Identity already registered; resolve duplicate first');
 c.customerStatus=status;c.customerStatusReason=input.reason.trim();return {id:c.id};
 }
 function requireActiveCustomer_(state,id){const c=state.customers.find(x=>x.id===id);if(!c||['DELETED','ARCHIVED'].includes(c.customerStatus))throw Error('Active customer required');return c;}
 function testCustomerStatus(){requireOwner_();let n=0;const check=x=>{if(!x)throw Error('Customer status check '+(n+1));n++},deny=fn=>{let rejected=false;try{fn()}catch(e){rejected=true}check(rejected)};
 const s={customers:[{id:'C1',identity:'ABC123'},{id:'C2',identity:'DEF123'}],applications:[],loans:[],fees:[]},v={id:'C1',confirm:'C1',reason:'Duplicate registration'};
 deny(()=>customerStatus_(s,{...v,status:'DELETED'},[['D1','C1']]));deny(()=>customerStatus_(s,{...v,status:'DELETED',confirm:'C2'}));s.fees.push({customerId:'C1'});deny(()=>customerStatus_(s,{...v,status:'DELETED'}));s.fees=[];s.loans.push({customerId:'C1',status:'ACTIVE'});deny(()=>customerStatus_(s,{...v,status:'ARCHIVED'}));s.loans[0].status='CLOSED';deny(()=>customerStatus_(s,{...v,status:'DELETED'}));customerStatus_(s,{...v,status:'ARCHIVED'});check(s.customers[0].customerStatus==='ARCHIVED'&&s.loans.length===1);deny(()=>requireActiveCustomer_(s,'C1'));customerStatus_(s,{...v,status:'ACTIVE'});check(requireActiveCustomer_(s,'C1').id==='C1');s.loans=[];customerStatus_(s,{...v,status:'DELETED'});check(s.customers.length===2&&s.customers[0].customerStatus==='DELETED');deny(()=>requireActiveCustomer_(s,'C1'));s.customers[1].identity='ABC123';deny(()=>customerStatus_(s,{...v,status:'ACTIVE'}));s.applications.push({customerId:'C2',status:'PENDING'});deny(()=>customerStatus_(s,{id:'C2',confirm:'C2',reason:'Test pending application',status:'ARCHIVED'}));return n;}
