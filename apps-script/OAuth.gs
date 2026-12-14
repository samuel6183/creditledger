// OAuth identity pilot only: no operational employee sessions or data access.
function oauthConfig_(){
 const p=PropertiesService.getScriptProperties();
 const clientId=p.getProperty('OAUTH_CLIENT_ID'),secret=p.getProperty('OAUTH_CLIENT_SECRET'),redirect=p.getProperty('OAUTH_REDIRECT_URI');
 if(!clientId||!secret||!redirect||!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(redirect))throw Error('OAuth configuration incomplete');
 return {clientId,secret,redirect};
}
function oauthRandom_(){return Utilities.getUuid().replace(/-/g,'')+Utilities.getUuid().replace(/-/g,'');}
function oauthDigest_(v){return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,v)).replace(/=+$/,'');}
function oauthQuery_(v){return Object.keys(v).map(k=>encodeURIComponent(k)+'='+encodeURIComponent(v[k])).join('&');}
function oauthStart(){
 const c=oauthConfig_(),state=oauthRandom_(),verifier=oauthRandom_(),binding=oauthRandom_();
 CacheService.getScriptCache().put('oauth:'+state,JSON.stringify({verifier,bindingHash:oauthDigest_(binding),expires:Date.now()+300000}),300);
 const url='https://accounts.google.com/o/oauth2/v2/auth?'+oauthQuery_({client_id:c.clientId,redirect_uri:c.redirect,response_type:'code',scope:'openid email',state,code_challenge:oauthDigest_(verifier),code_challenge_method:'S256',prompt:'select_account'});
 return {url,state,binding};
}
function oauthTakeState_(state,binding){
 if(!/^[a-f0-9]{64}$/.test(state)||! /^[a-f0-9]{64}$/.test(binding))throw Error('Invalid login attempt');
 const lock=LockService.getScriptLock();lock.waitLock(10000);
 try{const cache=CacheService.getScriptCache(),key='oauth:'+state,raw=cache.get(key);if(!raw)throw Error('Login expired or already used');
 const record=JSON.parse(raw);if(record.expires<Date.now()||record.bindingHash!==oauthDigest_(binding))throw Error('Login verification failed');
 cache.remove(key);return record.verifier;}finally{lock.releaseLock();}
}
function oauthClassify_(info,owner,users){
 if(!info||info.email_verified!==true||typeof info.sub!=='string'||!info.sub||typeof info.email!=='string'||!info.email.trim())return 'UNVERIFIED_IDENTITY';
 const email=normalizeEmail_(info.email);
 // Gmail is authoritative; external addresses require additional domain/account binding.
 if(!email.endsWith('@gmail.com'))return 'UNSUPPORTED_EMAIL_DOMAIN';
 if(email===normalizeEmail_(owner))return 'OWNER_VERIFIED';
 const user=Object.prototype.hasOwnProperty.call(users,email)?users[email]:null;
 if(!user)return 'UNREGISTERED';
 if(user.oauthSubject&&user.oauthSubject!==info.sub)return 'SUBJECT_MISMATCH';
 return user.active===true?'REGISTERED_ACTIVE':'REGISTERED_SUSPENDED';
}
function oauthComplete(state,binding,code){
 if(typeof code!=='string'||!code||code.length>4096)throw Error('Invalid authorization response');
 const c=oauthConfig_(),verifier=oauthTakeState_(state,binding);
 const response=UrlFetchApp.fetch('https://oauth2.googleapis.com/token',{method:'post',payload:{code,client_id:c.clientId,client_secret:c.secret,redirect_uri:c.redirect,grant_type:'authorization_code',code_verifier:verifier},muteHttpExceptions:true,followRedirects:false});
 if(response.getResponseCode()!==200)throw Error('Google token exchange failed');
 const token=JSON.parse(response.getContentText());
 if(typeof token.access_token!=='string'||!token.access_token)throw Error('Google token missing');
 // The access token is obtained directly from Google's HTTPS token endpoint,
 // bound to this confidential client, code, redirect URI and PKCE verifier.
 const result=UrlFetchApp.fetch('https://openidconnect.googleapis.com/v1/userinfo',{headers:{Authorization:'Bearer '+token.access_token},muteHttpExceptions:true,followRedirects:false});
 if(result.getResponseCode()!==200)throw Error('Google identity verification failed');
 const info=JSON.parse(result.getContentText()),p=PropertiesService.getScriptProperties();
 const status=oauthClassify_(info,p.getProperty('SECURITY_OWNER_EMAIL'),JSON.parse(p.getProperty('ACCESS_USERS')||'{}'));
 return {workspaceUrl:c.redirect+"?employee=1",status,employeeOperationsEnabled:status==='REGISTERED_ACTIVE'&&p.getProperty('EMPLOYEE_ACCESS_ENABLED')==='true',...(status==='REGISTERED_ACTIVE'&&p.getProperty('EMPLOYEE_ACCESS_ENABLED')==='true'?{session:issueEmployeeSession_(info)}:{})};
}
function oauthPage_(callback){
 const head='<!doctype html><html><head><base target="_top"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font:16px system-ui;background:#f3f6fa;color:#142c43;padding:28px}main{max-width:580px;margin:40px auto;background:white;padding:28px;border:1px solid #dfe6ed;border-radius:12px}button,a{display:inline-block;background:#1c7763;color:white;border:0;padding:12px;border-radius:6px;font:inherit;text-decoration:none}p{line-height:1.5}</style></head><body><main><h1>CreditLedger</h1><h2>Google OAuth identity pilot</h2><p>Verified employee sign-in. Fictional testing only.</p>';
 const start='<button id="start">Prepare Google sign-in</button><p id="next"></p><p id="out" role="status"></p><script>document.getElementById("start").onclick=()=>{const o=document.getElementById("out");o.textContent="Preparing…";google.script.run.withSuccessHandler(r=>{const a=document.createElement("a");a.href=r.url;a.target="_top";a.textContent="Continue to Google";document.getElementById("next").replaceChildren(a);o.textContent="Copy this one-time verification key before continuing: "+r.binding;}).withFailureHandler(()=>o.textContent="OAuth setup unavailable").oauthStart()}</script>';
 const finish='<label>One-time verification key <input id="binding" autocomplete="off"></label><p><button id="finish">Verify account</button></p><p id="out" role="status"></p><script>document.getElementById("finish").onclick=()=>{const o=document.getElementById("out");o.textContent="Verifying…";google.script.url.getLocation(loc=>{google.script.run.withSuccessHandler(r=>{o.textContent=r.status;if(r.session){sessionStorage.setItem("creditledgerSession",JSON.stringify(r.session));const a=document.createElement("a");a.href=r.workspaceUrl;a.target="_top";a.textContent="Open employee workspace";o.append(document.createElement("br"),a)}}).withFailureHandler(()=>o.textContent="Verification failed or expired; start again").oauthComplete(loc.parameter.state||"",document.getElementById("binding").value.trim(),loc.parameter.code||"")})}</script>';
 return HtmlService.createHtmlOutput(head+(callback?finish:start)+'</main></body></html>').setTitle('CreditLedger | Google authentication');
}
function testOAuthPolicy(){
 const owner='owner@gmail.com',employee='employee@gmail.com',users={[employee]:{active:true,oauthSubject:'123'}};
 const info={email:employee,email_verified:true,sub:'123'};
 const cases=[[info,'REGISTERED_ACTIVE'],[{...info,email:owner},'OWNER_VERIFIED'],[{...info,email:'other@gmail.com'},'UNREGISTERED'],[{...info,email_verified:false},'UNVERIFIED_IDENTITY'],[{...info,sub:'456'},'SUBJECT_MISMATCH'],[{...info,email:'person@example.com'},'UNSUPPORTED_EMAIL_DOMAIN'],[{...info,sub:''},'UNVERIFIED_IDENTITY']];
 for(const [v,w] of cases)if(oauthClassify_(v,owner,users)!==w)throw Error('OAuth policy failure');
 users[employee].active=false;if(oauthClassify_(info,owner,users)!=='REGISTERED_SUSPENDED')throw Error('Suspension failure');
 console.log('OAUTH POLICY TESTS PASSED: 8');return 8;
}
