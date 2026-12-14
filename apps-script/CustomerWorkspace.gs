// Synthetic customer onboarding and account lookup.
function customerProfile_(state,input){
 const name=String(input.name||'').trim(),identity=String(input.identity||'').trim().toUpperCase(),phone=String(input.phone||'').trim();
 if(!name||name.length>100||/^[=+@-]/.test(name)||! /^[A-Z0-9]{5,20}$/.test(identity)||! /^\+?[0-9]{9,15}$/.test(phone))throw Error('Valid name, ID/passport and phone required');
 if(state.customers.some(c=>c.id!==input.id&&c.identity===identity))throw Error('Identity already registered');
 const out={name,identity,phone};
 for(const k of ['email','address','occupation','employer','nextOfKin','nextOfKinPhone']){const v=String(input[k]||'').trim();if(v.length>150)throw Error('Profile field too long');out[k]=v;}
 if(out.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(out.email))throw Error('Invalid email');
 if(out.nextOfKinPhone&&!/^\+?[0-9]{9,15}$/.test(out.nextOfKinPhone))throw Error('Invalid next of kin phone');
 return out;
}
function testCustomerWorkspace(){
 requireOwner_();let s=newSandbox(),n=0;const check=v=>{if(!v)throw Error('Workspace check '+(n+1));n++},act=(a,i)=>{const r=sandboxAction(s,a,i);s=r.state;return r.result},deny=f=>{let bad=false;try{f()}catch(e){bad=true}check(bad)};
 const v={name:'Synthetic One',identity:'DEMO12345',phone:'0700000000',profileVersion:1};
 const c=act('customer',v);check(c.identity==='DEMO12345');check(c.phone==='0700000000');deny(()=>act('customer',v));deny(()=>act('customer',{...v,identity:''}));
 const old=act('customer',{name:'Legacy'});check(!old.identity);act('customerProfile',{...v,id:old.id,identity:'DEMO12346'});check(s.customers[1].identity==='DEMO12346');deny(()=>act('customerProfile',{...v,id:old.id}));
 check(s.ledger.length===0);check(s.audit.length===3);console.log('CUSTOMER WORKSPACE TESTS PASSED: '+n);return n;
}
