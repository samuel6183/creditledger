// OAuth employee sessions; absolute nine-hour expiry; no token stored in plaintext.
// Only explicit allowlisted RPCs are exposed by employeeRpc.
const EMPLOYEE_SESSION_MS=9*60*60*1000;
let employeeActorContext_=null;
function employeeSessionPolicy_(record,now,owner,users,enabled,temporaryCredential){
 if(!enabled||!record||!Number.isFinite(record.issued)||record.issued>now||!Number.isFinite(record.expires)||record.expires<=now||record.expires-record.issued!==EMPLOYEE_SESSION_MS)throw Error('Employee session expired or disabled');
 const u=users[record.email];if(!u||u.active!==true||(record.auth==='temporary'?(!temporaryCredential||temporaryCredential.version!==record.sub):u.oauthSubject!==record.sub))throw Error('Employee access revoked');
 return resolveAccess_(record.email,owner,users,true);
}
function issueEmployeeSession_(info){
 const p=PropertiesService.getScriptProperties(),lock=LockService.getScriptLock();lock.waitLock(10000);
 try{const owner=normalizeEmail_(p.getProperty('SECURITY_OWNER_EMAIL')),users=JSON.parse(p.getProperty('ACCESS_USERS')||'{}'),email=normalizeEmail_(info.email);
 if(p.getProperty('EMPLOYEE_ACCESS_ENABLED')!=='true'||oauthClassify_(info,owner,users)!=='REGISTERED_ACTIVE')throw Error('Employee access unavailable');
 const u=users[email];if(!u.oauthSubject)u.oauthSubject=info.sub;p.setProperty('ACCESS_USERS',JSON.stringify(users));
 const token=oauthRandom_(),issued=Date.now(),record={email,sub:info.sub,issued,expires:issued+EMPLOYEE_SESSION_MS};
 // One active session per employee; new login revokes old token.
 p.setProperty('EMPLOYEE_SESSION:'+email,JSON.stringify({...record,hash:oauthDigest_(token)}));
 return {email,token,expires:record.expires};
 }finally{lock.releaseLock();}
}
function employeeSessionActor_(email,token){
 if(typeof token!=='string'||! /^[a-f0-9]{64}$/.test(token)||typeof email!=='string')throw Error('Employee login required');
 const p=PropertiesService.getScriptProperties(),owner=normalizeEmail_(p.getProperty('SECURITY_OWNER_EMAIL'));email=normalizeEmail_(email);
 if(!owner||storageEnvironment_().mode!=='TEST'||normalizeEmail_(Session.getEffectiveUser().getEmail())!==owner)throw Error('Execution identity mismatch');
 const r=JSON.parse(p.getProperty('EMPLOYEE_SESSION:'+email)||'null');
 if(!r||r.hash!==oauthDigest_(token)||r.email!==email)throw Error('Employee session invalid');
 const credential=r.auth==='temporary'?JSON.parse(temporaryTestGate_().getProperty('TEMP_CREDENTIAL:'+email)||'null'):null;
 return employeeSessionPolicy_(r,Date.now(),owner,JSON.parse(p.getProperty('ACCESS_USERS')||'{}'),p.getProperty('EMPLOYEE_ACCESS_ENABLED')==='true',credential);
}
function employeeLogout(email,token){
 const lock=LockService.getScriptLock();lock.waitLock(10000);try{const a=employeeSessionActor_(email,token);PropertiesService.getScriptProperties().deleteProperty('EMPLOYEE_SESSION:'+a.email);return true;}finally{lock.releaseLock();}
}
function employeeRpc(email,token,name,args){
 const a=employeeSessionActor_(email,token);
 const routes={loadWorkspaceFast:[loadWorkspaceFast,null],loadWorkspace:[loadWorkspace,null],loadSandboxState:[loadSandboxState,null],getAccessProfile:[getAccessProfile,null],saveSandboxAction:[saveSandboxAction,null],getApprovalCandidates:[getApprovalCandidates,'applications.write'],analyzeMpesaStatement:[analyzeMpesaStatement,'applications.write'],assessMpesaAffordability:[assessMpesaAffordability,'applications.write'],saveApplicationAssessment:[saveApplicationAssessment,'applications.write'],getCreditAppraisal:[getCreditAppraisal,'applications.read'],saveCreditReview:[saveCreditReview,'applications.write'],listDocuments:[listDocuments,'documents.read'],downloadCustomerDocument:[downloadCustomerDocument,'documents.read'],uploadDocument:[uploadDocument,'documents.write'],quoteLoan:[quoteLoan,null]};
 if(!Object.prototype.hasOwnProperty.call(routes,name)||!Array.isArray(args)||args.length>8)throw Error('Employee operation unavailable');
 const [fn,perm]=routes[name];if(perm)requirePermission_(a,perm);
 employeeActorContext_={email,token};try{return fn(...args)}finally{employeeActorContext_=null}
}
function enableEmployeeTesting(){
 requireOwner_();oauthConfig_();if(storageEnvironment_().mode!=='TEST')throw Error('Employee testing restricted to TEST');const lock=LockService.getScriptLock();lock.waitLock(10000);try{const p=PropertiesService.getScriptProperties();p.setProperty('EMPLOYEE_ACCESS_ENABLED','true');}finally{lock.releaseLock();}console.log('EMPLOYEE TESTING ENABLED — fictional records only');
}
function disableEmployeeTesting(){requireOwner_();const lock=LockService.getScriptLock();lock.waitLock(30000);try{const p=PropertiesService.getScriptProperties();p.setProperties({EMPLOYEE_ACCESS_ENABLED:'false',TEMP_TEST_LOGIN:'false'});for(const k of p.getKeys())if(k.startsWith('EMPLOYEE_SESSION:'))p.deleteProperty(k);}finally{lock.releaseLock();}}
function testEmployeeSessions(){
 let n=0;const check=v=>{if(!v)throw Error('Session check '+(n+1));n++},deny=f=>{let b=false;try{f()}catch(e){b=true}check(b)};
 const email='officer@gmail.com',owner='owner@gmail.com',users={[email]:{active:true,oauthSubject:'sub',role:'Loan officer',permissions:ACCESS_ROLES['Loan officer'],limitCents:100000}},r={email,sub:'sub',issued:1000,expires:1000+EMPLOYEE_SESSION_MS};
 check(employeeSessionPolicy_(r,1001,owner,users,true).email===email);deny(()=>employeeSessionPolicy_(r,r.expires,owner,users,true));deny(()=>employeeSessionPolicy_(r,1001,owner,users,false));deny(()=>employeeSessionPolicy_({...r,sub:'wrong'},1001,owner,users,true));deny(()=>employeeSessionPolicy_({...r,expires:r.expires+1},1001,owner,users,true));users[email].active=false;deny(()=>employeeSessionPolicy_(r,1001,owner,users,true));return n;
}
