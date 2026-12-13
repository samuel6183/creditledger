/**
 * Employee OAuth session adapter for the V2 test deployment.
 * Requires original oauthConfig_, oauthTakeState_, oauthClassify_, resolveAccess_.
 * Do not deploy alongside unrestricted legacy RPC endpoints.
 * Session tokens are bearer credentials; never log, persist in browser storage,
 * or include in URLs. Sessions have a fixed nine-hour lifetime. Only token digests are stored server-side.
 */
const CL_SESSION_TTL_MS = 9 * 60 * 60 * 1000;
function clSessionKey_(token){
 if(typeof token!=='string'||! /^[a-f0-9]{64}$/.test(token))throw Error('Authentication required');
 return 'cl-session:'+oauthDigest_(token);
}
function clAssertTestEnvironment_(){
 const p=PropertiesService.getScriptProperties();
 if(!p.getProperty('DATABASE_ID')||p.getProperty('DATABASE_ID')!==p.getProperty('CL_TEST_SPREADSHEET_ID'))throw Error('Test database required');
 return p;
}
function clOAuthSessionComplete(state,binding,code){
 const p=clAssertTestEnvironment_();
 if(p.getProperty('CL_V2_SESSIONS_ENABLED')!=='true')throw Error('Employee sessions disabled');
 if(typeof code!=='string'||!code||code.length>4096)throw Error('Invalid authorization response');
 const c=oauthConfig_(),verifier=oauthTakeState_(state,binding);
 const exchange=UrlFetchApp.fetch('https://oauth2.googleapis.com/token',{method:'post',payload:{code,client_id:c.clientId,client_secret:c.secret,redirect_uri:c.redirect,grant_type:'authorization_code',code_verifier:verifier},muteHttpExceptions:true,followRedirects:false});
 if(exchange.getResponseCode()!==200)throw Error('Google token exchange failed');
 const access=JSON.parse(exchange.getContentText()).access_token;
 if(typeof access!=='string'||!access)throw Error('Google access token missing');
 const response=UrlFetchApp.fetch('https://openidconnect.googleapis.com/v1/userinfo',{headers:{Authorization:'Bearer '+access},muteHttpExceptions:true,followRedirects:false});
 if(response.getResponseCode()!==200)throw Error('Identity verification failed');
 const info=JSON.parse(response.getContentText());
 const lock=LockService.getScriptLock();lock.waitLock(10000);
 try{
  const owner=p.getProperty('SECURITY_OWNER_EMAIL'),users=JSON.parse(p.getProperty('ACCESS_USERS')||'{}');
  const status=oauthClassify_(info,owner,users);
  if(status!=='REGISTERED_ACTIVE'&&status!=='OWNER_VERIFIED')throw Error('Account not authorized');
  const email=normalizeEmail_(info.email);
  // Require owner-prebound subject for employees; email alone is insufficient.
  if(status==='REGISTERED_ACTIVE'&&(!users[email].oauthSubject||users[email].oauthSubject!==info.sub))throw Error('Account binding required');
  const actor=resolveAccess_(email,owner,users,p.getProperty('EMPLOYEE_ACCESS_ENABLED')==='true');
  const now=Date.now();
  const all=p.getProperties();
  for(const [key,value] of Object.entries(all)){
   if(key.startsWith('cl-session:')){
    try{if(JSON.parse(value).expires<=now)p.deleteProperty(key);}catch(e){p.deleteProperty(key);}
   }
  }
  const token=oauthRandom_(),expires=now+CL_SESSION_TTL_MS;
  p.setProperty(clSessionKey_(token),JSON.stringify({email,sub:info.sub,expires}));
  return {token,expires,profile:{email:actor.email,role:actor.role,permissions:actor.permissions,limitCents:actor.limitCents}};
 }finally{lock.releaseLock();}
}
function clSessionActor_(token){
 const p=clAssertTestEnvironment_();
 if(p.getProperty('CL_V2_SESSIONS_ENABLED')!=='true')throw Error('Sessions disabled');
 const raw=p.getProperty(clSessionKey_(token));
 if(!raw)throw Error('Session expired');
 const session=JSON.parse(raw);
 if(session.expires<=Date.now())throw Error('Session expired');
 const owner=p.getProperty('SECURITY_OWNER_EMAIL'),users=JSON.parse(p.getProperty('ACCESS_USERS')||'{}');
 if(normalizeEmail_(Session.getEffectiveUser().getEmail())!==normalizeEmail_(owner))throw Error('Unexpected execution identity');
 const a=resolveAccess_(session.email,owner,users,p.getProperty('EMPLOYEE_ACCESS_ENABLED')==='true');
 if(!a.owner&&users[a.email].oauthSubject!==session.sub)throw Error('Account binding changed');
 return a;
}
function clSessionLogout(token){clAssertTestEnvironment_().deleteProperty(clSessionKey_(token));return {signedOut:true};}
function clV2Profile(token){const a=clSessionActor_(token);return {email:a.email,role:a.role,permissions:a.permissions,limitCents:a.limitCents};}
/** Owner must verify the subject through a trusted onboarding process first. */
function clBindEmployeeSubject_(email,subject){
 requireOwner_();const p=clAssertTestEnvironment_();
 if(typeof subject!=='string'||!/^\d{1,128}$/.test(subject))throw Error('Invalid Google subject');
 const lock=LockService.getScriptLock();lock.waitLock(10000);
 try{
  const users=JSON.parse(p.getProperty('ACCESS_USERS')||'{}');email=normalizeEmail_(email);
  if(!Object.prototype.hasOwnProperty.call(users,email))throw Error('Employee missing');
  if(Object.entries(users).some(([e,u])=>e!==email&&u.oauthSubject===subject))throw Error('Subject already bound');
  users[email].oauthSubject=subject;p.setProperty('ACCESS_USERS',JSON.stringify(users));
 }finally{lock.releaseLock();}
}
