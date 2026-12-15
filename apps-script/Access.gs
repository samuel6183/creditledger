// Development only. Multi-user access remains disabled until identity is verified.
const ACCESS_PERMISSIONS=['customers.read','customers.write','products.read','products.write','applications.read','applications.write','loans.approve','loans.disburse','loans.read','payments.read','payments.write','assets.read','accounting.read','audit.read','documents.read','documents.write','users.manage'];
const ACTION_PERMISSION={customerStatus:'users.manage',postPenalty:'users.manage',payPenalty:'users.manage',waivePenalty:'users.manage',requestWriteOff:'applications.write',decideWriteOff:'loans.approve',recoverWriteOff:'users.manage',requestRestructure:'applications.write',decideRestructure:'loans.approve',capital:'users.manage',expense:'users.manage',customer:'customers.write',customerProfile:'customers.write',applicationParties:'applications.write',assignApproval:'applications.write',returnCorrection:'loans.approve',rejectApplication:'loans.approve',voidTestApplication:'users.manage',product:'products.write',apply:'applications.write',approve:'loans.approve',disburse:'loans.disburse',earlySettlement:'users.manage',reverseRepayment:'users.manage',repay:'payments.write',fee:'payments.write',followUp:'loans.read'};
const ACCESS_ROLES={
 'Loan officer':['customers.read','customers.write','products.read','applications.read','applications.write','loans.read','documents.read','documents.write'],
 'Credit approver':['customers.read','products.read','applications.read','loans.read','loans.approve','documents.read'],
 'Cashier':['customers.read','applications.read','loans.read','loans.disburse','payments.read','payments.write'],
 'Accountant':['loans.read','payments.read','accounting.read'],
 'Auditor':['audit.read','accounting.read','loans.read','payments.read'],
 'Administrator':ACCESS_PERMISSIONS.slice()
};
function normalizeEmail_(email){return String(email||'').trim().toLowerCase();}
function resolveAccess_(email,owner,users,enabled){
 email=normalizeEmail_(email);owner=normalizeEmail_(owner);
 if(!email||!owner)throw Error('Authenticated identity unavailable');
 if(email===owner)return {email,role:'Owner',permissions:ACCESS_PERMISSIONS.slice(),limitCents:100000000000,owner:true};
 if(!enabled)throw Error('Employee access disabled');
 const user=Object.prototype.hasOwnProperty.call(users,email)?users[email]:null;
 if(!user||user.active!==true)throw Error('Access denied');
 return {email,role:user.role,permissions:user.permissions.filter(p=>ACCESS_PERMISSIONS.includes(p)&&p!=='users.manage'),limitCents:user.limitCents,owner:false};
}
function requirePermission_(actor,permission){if(!actor.permissions.includes(permission))throw Error('Permission denied: '+permission);}
function accessPolicy_(actor,action,input,state,makers){
 const perm=Object.prototype.hasOwnProperty.call(ACTION_PERMISSION,action)&&ACTION_PERMISSION[action];
 if(!perm)throw Error('Unknown action');
 requirePermission_(actor,perm);
 if(action==='customerStatus'&&!actor.owner)throw Error('Owner only');
 if(['requestRestructure','decideRestructure'].includes(action)){const l=state.loans.find(x=>x.id===input.loanId);if(!l)throw Error('Loan not found');if(action==='decideRestructure'&&input.decision==='approve'&&(!l.restructurePending||l.restructurePending.principal>actor.limitCents))throw Error('Approval limit exceeded');}
 if(action==='decideWriteOff'&&input.decision==='approve'){const l=state.loans.find(x=>x.id===input.loanId);if(!l?.writeOffPending||l.writeOffPending.principal>actor.limitCents)throw Error('Approval limit exceeded');}
 if(action==='approve'||action==='disburse'){
 const a=state.applications.find(x=>x.id===input.id);
 if(!a)throw Error('Application not found');
 if(action==='approve'){
 if(a.assignment?.reviewOnly)throw Error('Review-only assignment cannot approve');
 if(!makers[a.id])throw Error('Legacy application lacks verified maker; cannot approve');
 if(makers[a.id]===actor.email)throw Error('Maker cannot approve own application');
 if(a.routingPolicy||a.assignment)approverGate_(actor,a);
 if(a.principal>actor.limitCents)throw Error('Approval limit exceeded');
 }
 }
}
function scopedState_(actor,state){
 const can=p=>actor.permissions.includes(p);
 return {customers:can('customers.read')?state.customers.filter(c=>actor.owner||c.customerStatus!=='DELETED'):[],products:can('products.read')?state.products:[],applications:can('applications.read')?state.applications:[],loans:can('loans.read')?state.loans:[],assets:can('assets.read')?state.assets:[],payments:can('payments.read')?state.payments:[],fees:can('payments.read')?(state.fees||[]):[],ledger:can('accounting.read')?state.ledger:[],audit:can('audit.read')?state.audit:[]};
}
function actor_(){
 if(employeeActorContext_)return employeeSessionActor_(employeeActorContext_.email,employeeActorContext_.token);
 const p=PropertiesService.getScriptProperties(),owner=p.getProperty('SECURITY_OWNER_EMAIL');
 if(!owner)throw Error('Run setupAccessControl as deployment owner first');
 if(normalizeEmail_(Session.getEffectiveUser().getEmail())!==normalizeEmail_(owner))throw Error('Unexpected execution identity');
 return resolveAccess_(Session.getActiveUser().getEmail(),owner,JSON.parse(p.getProperty('ACCESS_USERS')||'{}'),false);
}
function setupAccessControl(){
 requireOwner_();
 const p=PropertiesService.getScriptProperties(),email=normalizeEmail_(Session.getActiveUser().getEmail());
 if(!email)throw Error('Owner identity unavailable');
 const existing=p.getProperty('SECURITY_OWNER_EMAIL');
 if(existing&&normalizeEmail_(existing)!==email)throw Error('Owner already configured');
 p.setProperty('SECURITY_OWNER_EMAIL',email);
 if(!p.getProperty('ACCESS_USERS'))p.setProperty('ACCESS_USERS','{}');
 p.setProperty('EMPLOYEE_ACCESS_ENABLED','false');
 console.log('ACCESS CONTROL READY; employee access remains disabled');
}
function companyBrand_(props){const raw=String(props.getProperty('COMPANY_NAME')||'').trim(),name=/^[A-Za-z0-9][A-Za-z0-9 .&_-]{2,79}$/.test(raw)?raw:'CreditLedger';const theme=props.getProperty('COMPANY_THEME')||'navy';const palettes={navy:{sidebar:'#142c43',accent:'#1c7763'},forest:{sidebar:'#183e35',accent:'#216b4f'},slate:{sidebar:'#303c52',accent:'#435d85'},plum:{sidebar:'#493249',accent:'#765077'}};const colors=Object.prototype.hasOwnProperty.call(palettes,theme)?palettes[theme]:palettes.navy;return {name,theme:Object.prototype.hasOwnProperty.call(palettes,theme)?theme:'navy',...colors,logo:companyLogo_(props.getProperty('COMPANY_LOGO')||'')};}
// Small embedded raster logo only; no external URLs, SVG or Drive sharing.
function companyLogo_(value){
 if(!value)return '';
 if(typeof value!=='string'||value.length>8000)return '';
 const m=/^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
 if(!m||m[2].length%4!==0)return '';
 try{const bytes=Utilities.base64Decode(m[2]);if(bytes.length>5900)return '';validateDocument_(m[1]==='png'?'logo.png':'logo.jpg','image/'+m[1],bytes);return value;}catch(e){return '';}
}
function companySettingsInput_(input){
 if(!input||typeof input.name!=='string'||!/^[A-Za-z0-9][A-Za-z0-9 .&_-]{2,79}$/.test(input.name.trim()))throw Error('Enter a valid company name');
 if(!['navy','forest','slate','plum'].includes(input.theme))throw Error('Invalid company theme');
 for(const k of ['registration','processing'])if(typeof input[k]!=='string'||!/^\d+(?:\.\d{1,2})?$/.test(input[k]))throw Error('Enter valid fee amounts');
 const values={COMPANY_NAME:input.name.trim(),COMPANY_THEME:input.theme,REGISTRATION_FEE_KES:input.registration,PROCESSING_FEE_PERCENT:input.processing};
 configuredFeeTerms_({getProperty:k=>values[k]??null});
 if(input.logo!==undefined){if(typeof input.logo!=='string'||(input.logo&&!companyLogo_(input.logo)))throw Error('Logo must be a small PNG or JPEG (maximum 5.9 KB encoded image bytes)');values.COMPANY_LOGO=input.logo;}
 return values;
}
function saveCompanySettings(input){
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{const a=actor_();if(!a.owner||storageEnvironment_().mode!=='TEST')throw Error('Only the TEST installation owner may change settings');
 const p=PropertiesService.getScriptProperties(),v=companySettingsInput_(input);p.setProperties(v);console.log(JSON.stringify({event:'COMPANY_SETTINGS_UPDATED',actor:a.email,utc:new Date().toISOString(),fields:Object.keys(v)}));return {company:companyBrand_(p),setup:setupWidgetStatus_(p,Date.now())};
 }finally{lock.releaseLock();}
}
function testCompanySettingsControls(){requireOwner_();let n=0;const check=x=>{if(!x)throw Error('Company settings check '+(n+1));n++},deny=fn=>{let b=false;try{fn()}catch(e){b=true}check(b)};const base={name:'Example Finance',theme:'forest',registration:'750.25',processing:'2.5'};const v=companySettingsInput_(base);check(v.COMPANY_NAME==='Example Finance'&&v.REGISTRATION_FEE_KES==='750.25');check(v.COMPANY_THEME==='forest'&&v.PROCESSING_FEE_PERCENT==='2.5');check(!('COMPANY_LOGO' in v));check(companySettingsInput_({...base,logo:''}).COMPANY_LOGO==='');deny(()=>companySettingsInput_({...base,name:'<script>'}));deny(()=>companySettingsInput_({...base,theme:'evil'}));deny(()=>companySettingsInput_({...base,registration:'-1'}));deny(()=>companySettingsInput_({...base,processing:'11'}));deny(()=>companySettingsInput_({...base,logo:'https://example.com/logo.png'}));deny(()=>companySettingsInput_({...base,logo:'data:image/svg+xml;base64,AAAA'}));check(!('DATABASE_ID' in companySettingsInput_({...base,DATABASE_ID:'evil'})));check(companySettingsInput_({...base,registration:'0',processing:'0'}).REGISTRATION_FEE_KES==='0');console.log('COMPANY SETTINGS CONTROL TESTS PASSED: '+n);return n;}
function setupWidgetStatus_(props,now){
 const users=JSON.parse(props.getProperty('ACCESS_USERS')||'{}'),terms=configuredFeeTerms_(props),last=props.getProperty('LAST_BACKUP_SUCCESS'),age=last?Date.parse(last):NaN;
 return {companyConfigured:!!props.getProperty('COMPANY_NAME'),registrationFee:terms.registration,processingBps:terms.processingBps,activeEmployees:Object.values(users).filter(u=>u.active===true).length,employeeAccess:props.getProperty('EMPLOYEE_ACCESS_ENABLED')==='true',backupConfigured:!!props.getProperty('BACKUP_FOLDER_ID'),backupFresh:Number.isFinite(age)&&age<=now&&now-age<=36*3600000&&!props.getProperty('LAST_BACKUP_ERROR'),lastBackup:last||null};
}
function getAccessProfile(){const a=actor_(),p=PropertiesService.getScriptProperties();return {...a,company:companyBrand_(p),environment:storageEnvironment_().mode,roles:ACCESS_ROLES,availablePermissions:ACCESS_PERMISSIONS.filter(p=>p!=='users.manage'),...(a.owner?{setup:setupWidgetStatus_(p,Date.now())}:{})};}
function testSetupWidgetStatus(){requireOwner_();let n=0;const now=Date.parse('2026-12-15T12:00:00Z'),run=x=>setupWidgetStatus_({getProperty:k=>x[k]??null},now),check=x=>{if(!x)throw Error('Setup widget check '+(n+1));n++};const empty=run({});check(!empty.companyConfigured&&!empty.backupFresh&&empty.activeEmployees===0);check(empty.registrationFee===50000&&empty.processingBps===400);const ready=run({COMPANY_NAME:'Example Finance',ACCESS_USERS:'{"a":{"active":true},"b":{"active":false}}',BACKUP_FOLDER_ID:'fixture',LAST_BACKUP_SUCCESS:'2026-12-15T00:00:00Z'});check(ready.companyConfigured&&ready.activeEmployees===1);check(ready.backupConfigured&&ready.backupFresh);check(!ready.employeeAccess);check(!run({LAST_BACKUP_SUCCESS:'2026-12-13T00:00:00Z'}).backupFresh);check(!run({LAST_BACKUP_SUCCESS:'2026-12-15T00:00:00Z',LAST_BACKUP_ERROR:'failure'}).backupFresh);check(!run({LAST_BACKUP_SUCCESS:'2026-12-16T00:00:00Z'}).backupFresh);console.log('SETUP WIDGET TESTS PASSED: '+n);return n;}
function listAccessUsers(){const a=actor_();requirePermission_(a,'users.manage');if(!a.owner)throw Error('Owner manages access');return Object.entries(JSON.parse(PropertiesService.getScriptProperties().getProperty('ACCESS_USERS')||'{}')).map(([email,u])=>({email,...u}));}
function saveAccessUser(input){
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{const a=actor_();if(!a.owner)throw Error('Owner manages access');const email=normalizeEmail_(input.email);
 if(!/^[a-z0-9][a-z0-9._+%-]*@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email)||email===a.email||email.length>254)throw Error('Invalid employee email');
 if(!Object.prototype.hasOwnProperty.call(ACCESS_ROLES,input.role)||typeof input.active!=='boolean'||!Number.isSafeInteger(input.limitCents)||input.limitCents<0||input.limitCents>100000000000||!Array.isArray(input.permissions)||input.permissions.some(p=>!ACCESS_PERMISSIONS.includes(p)||p==='users.manage'))throw Error('Invalid employee settings');
 const p=PropertiesService.getScriptProperties(),users=JSON.parse(p.getProperty('ACCESS_USERS')||'{}');
 users[email]={...(users[email]?.oauthSubject?{oauthSubject:users[email].oauthSubject}:{}),...(users[email]?.name?{name:users[email].name}:{}),role:input.role,active:input.active,limitCents:input.limitCents,permissions:[...new Set(input.permissions)]};
 const json=JSON.stringify(users);if(json.length>8000)throw Error('Prototype user registry capacity exceeded');
 p.setProperty('ACCESS_USERS',json);p.deleteProperty('EMPLOYEE_SESSION:'+email);if(!input.active)p.deleteProperty('EMPLOYEE_INVITE:'+email);return {saved:true};
 }finally{lock.releaseLock();}
}
function testAccessControl(){
 const owner='owner@example.invalid',email='officer@example.invalid',users={};
 users[email]={role:'Loan officer',active:true,limitCents:100000,permissions:ACCESS_ROLES['Loan officer'].slice()};
 let checks=0;const check=(v)=>{if(!v)throw Error('Access test failed');checks++;};const deny=fn=>{let rejected=false;try{fn()}catch(e){rejected=true}check(rejected)};
 deny(()=>resolveAccess_('',owner,users,true));deny(()=>resolveAccess_('unknown@example.invalid',owner,users,true));deny(()=>resolveAccess_(email,owner,users,false));
 const a=resolveAccess_(email,owner,users,true);check(a.email===email);deny(()=>requirePermission_(a,'loans.approve'));deny(()=>requirePermission_(a,'documents.read.invalid'));
 users[email].active=false;deny(()=>resolveAccess_(email,owner,users,true));users[email].active=true;
 const admin=resolveAccess_(owner,owner,users,false);check(admin.owner);
 const approver={email:'approver@example.invalid',permissions:['loans.approve'],limitCents:100000};
 const s={applications:[{id:'A1',principal:100001}]};
 deny(()=>accessPolicy_(approver,'approve',{id:'A1'},s,{A1:approver.email}));deny(()=>accessPolicy_(approver,'approve',{id:'A1'},s,{A1:email}));deny(()=>accessPolicy_(approver,'approve',{id:'A1'},s,{}));
 s.applications[0].principal=100000;accessPolicy_(approver,'approve',{id:'A1'},s,{A1:email});checks++;
 const data={customers:[1],products:[1],applications:[1],loans:[1],assets:[1],payments:[1],ledger:[1],audit:[1]};const view=scopedState_(a,data);check(view.customers.length===1&&view.ledger.length===0&&view.payments.length===0&&view.audit.length===0);
 deny(()=>accessPolicy_(a,'repay',{},s,{}));console.log('ACCESS POLICY TESTS PASSED: '+checks);return checks;
}

function testCompanyBranding(){requireOwner_();let n=0;const check=x=>{if(!x)throw Error('Branding test '+(n+1));n++},brand=x=>companyBrand_({getProperty:k=>x[k]||null});check(brand({}).name==='CreditLedger');check(brand({COMPANY_NAME:'Example Finance'}).name==='Example Finance');check(brand({COMPANY_NAME:'<script>'}).name==='CreditLedger');check(brand({COMPANY_THEME:'forest'}).sidebar==='#183e35');check(brand({COMPANY_THEME:'constructor'}).sidebar==='#142c43');check(brand({COMPANY_THEME:'url(evil)'}).accent==='#1c7763');console.log('COMPANY BRANDING TESTS PASSED: '+n);return n;}
