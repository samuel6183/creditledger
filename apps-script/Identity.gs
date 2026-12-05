// Read-only diagnostic. No employee financial access is enabled by this endpoint.
function classifyIdentity_(active,effective,owner,users){
 active=normalizeEmail_(active);effective=normalizeEmail_(effective);owner=normalizeEmail_(owner);
 if(!owner||effective!==owner)return 'EXECUTION_IDENTITY_MISMATCH';
 if(!active)return 'IDENTITY_UNAVAILABLE';
 if(active===owner)return 'OWNER_SESSION';
 const u=Object.prototype.hasOwnProperty.call(users,active)?users[active]:null;
 if(!u)return 'UNREGISTERED';
 return u.active===true?'REGISTERED_ACTIVE':'REGISTERED_SUSPENDED';
}
function identityDiagnostic(){
 const p=PropertiesService.getScriptProperties();
 const active=normalizeEmail_(Session.getActiveUser().getEmail());
 const status=classifyIdentity_(active,Session.getEffectiveUser().getEmail(),p.getProperty('SECURITY_OWNER_EMAIL'),JSON.parse(p.getProperty('ACCESS_USERS')||'{}'));
 return {status,identified:!!active,employeeOperationsEnabled:false};
}
function identityPage_(){
 return HtmlService.createHtmlOutput('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font:16px system-ui;background:#f3f6fa;color:#142c43;padding:28px}main{max-width:600px;margin:40px auto;background:white;padding:28px;border:1px solid #dfe6ed;border-radius:12px}button{background:#1c7763;color:white;border:0;padding:12px;border-radius:6px;font:inherit}</style></head><body><main><h1>CreditLedger</h1><h2>Employee identity test</h2><p>Read-only diagnostic. No customer data or financial operations are available.</p><button id="run">Verify Google session</button><p id="result" role="status"></p><script>document.getElementById("run").onclick=()=>{const out=document.getElementById("result");out.textContent="Checking session…";google.script.run.withSuccessHandler(r=>{out.textContent=r.status+" | Employee operations disabled"}).withFailureHandler(()=>{out.textContent="Verification failed"}).identityDiagnostic()}</script></main></body></html>').setTitle('CreditLedger | Identity test');
}
function testIdentityDiagnostic(){
 const owner='owner@example.invalid',employee='employee@example.invalid',users={[employee]:{active:true}};
 const tests=[
 ['',owner,owner,users,'IDENTITY_UNAVAILABLE'],
 [owner,owner,owner,users,'OWNER_SESSION'],
 [employee,owner,owner,users,'REGISTERED_ACTIVE'],
 ['unknown@example.invalid',owner,owner,users,'UNREGISTERED'],
 [employee,employee,owner,users,'EXECUTION_IDENTITY_MISMATCH'],
 [employee,owner,owner,{[employee]:{active:false}},'REGISTERED_SUSPENDED'],
 [employee,owner,'',users,'EXECUTION_IDENTITY_MISMATCH'],
 [' EMPLOYEE@example.invalid ',owner,owner,users,'REGISTERED_ACTIVE']
 ];
 for(const [a,e,o,u,want] of tests)if(classifyIdentity_(a,e,o,u)!==want)throw Error('Identity test failed: '+want);
 console.log('IDENTITY DIAGNOSTIC TESTS PASSED: '+tests.length);return tests.length;
}
