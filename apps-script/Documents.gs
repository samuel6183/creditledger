// Development only. Upload synthetic documents, never real identity or financial records.
const DOCUMENT_TYPES=['National ID','Passport','Loan agreement','M-Pesa statement','Bank statement','Valuation report','Logbook','Insurance','Guarantor document','Guarantor 1 M-Pesa statement','Guarantor 2 M-Pesa statement','Payslip','Other'];
const DOCUMENT_HEADERS=['document_id','customer_id','loan_id','category','file_name','mime_type','bytes','drive_file_id','uploaded_utc','sha256'];
function documentContext_(){
 actor_();
 const p=PropertiesService.getScriptProperties(),env=storageEnvironment_(),rootId=env.folder,dbId=env.db;
 if(!rootId||!dbId)throw Error('Set DOCUMENTS_FOLDER_ID and DATABASE_ID in Script Properties');
 const root=DriveApp.getFolderById(rootId);
 assertPrivateDocumentFolder_(root);
 assertPrivateDatabase_(dbId);
 const db=SpreadsheetApp.openById(dbId);
 const t=db.getSheetByName('Documents')||db.insertSheet('Documents');
 if(!t.getLastRow()){t.appendRow(DOCUMENT_HEADERS);t.setFrozenRows(1);}
 if(JSON.stringify(t.getRange(1,1,1,10).getValues()[0])!==JSON.stringify(DOCUMENT_HEADERS))throw Error('Documents schema mismatch');
 return {root,t};
}
function assertPrivateDatabase_(id){const f=DriveApp.getFileById(id),owner=f.getOwner(),me=Session.getEffectiveUser().getEmail();if(!owner||!me||normalizeEmail_(owner.getEmail())!==normalizeEmail_(me)||f.getSharingAccess()!==DriveApp.Access.PRIVATE||f.getEditors().some(u=>normalizeEmail_(u.getEmail())!==normalizeEmail_(me))||f.getViewers().length)throw Error('Use an owner-only private database');}
function assertPrivateDocumentFolder_(folder){
 const owner=folder.getOwner(),me=Session.getEffectiveUser().getEmail();
 if(!owner||owner.getEmail().toLowerCase()!==me.toLowerCase()||folder.getSharingAccess()!==DriveApp.Access.PRIVATE||folder.getEditors().some(u=>u.getEmail().toLowerCase()!==me.toLowerCase())||folder.getViewers().length)throw Error('Use an owner-only private document folder');
}
function documentRows_(t){return t.getLastRow()>1?t.getRange(2,1,t.getLastRow()-1,10).getValues():[];}
function validateDocument_(name,mime,bytes){
 if(typeof name!=='string'||!name.trim()||name.length>150||/[\\/\x00-\x1f]/.test(name)||/^[=+@-]/.test(name.trim()))throw Error('Invalid file name');
 if(!bytes.length||bytes.length>5*1024*1024)throw Error('Maximum file size is 5 MB');
 const b=bytes.map(x=>x&255),ext=name.split('.').pop().toLowerCase();
 const pdf=mime==='application/pdf'&&ext==='pdf'&&b.slice(0,5).join(',')==='37,80,68,70,45';
 const jpg=mime==='image/jpeg'&&['jpg','jpeg'].includes(ext)&&b.slice(0,3).join(',')==='255,216,255';
 const png=mime==='image/png'&&ext==='png'&&b.slice(0,8).join(',')==='137,80,78,71,13,10,26,10';
 if(!pdf&&!jpg&&!png)throw Error('Only PDF, JPEG and PNG files with matching signatures are accepted');
}
function listDocuments(customerId){
 requirePermission_(actor_(),'documents.read');const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{const {t}=documentContext_();return documentRows_(t).filter(r=>!customerId||r[1]===customerId).map(r=>({id:r[0],customerId:r[1],loanId:r[2],category:r[3],name:r[4],mime:r[5],bytes:r[6],uploaded:String(r[8]),url:'https://drive.google.com/open?id='+encodeURIComponent(r[7])}));}finally{lock.releaseLock();}
}
function uploadDocument(input){
 requirePermission_(actor_(),'documents.write');
 if(!input||!/^doc-[a-zA-Z0-9_-]{8,100}$/.test(input.id)||!DOCUMENT_TYPES.includes(input.category)||typeof input.base64!=='string'||input.base64.length>7000000)throw Error('Invalid upload request');
 const bytes=Utilities.base64Decode(input.base64);validateDocument_(input.name,input.mime,bytes);
 const hash=Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,bytes).map(x=>('0'+(x&255).toString(16)).slice(-2)).join('');
 const state=loadSandboxState();
 if(!state.customers.some(c=>c.id===input.customerId))throw Error('Customer not found');
 const loanId=input.loanId||'';
 const guarantorStatement=GUARANTOR_STATEMENT_TYPES.includes(input.category);
 if(guarantorStatement){const a=state.applications.find(a=>a.id===loanId&&a.customerId===input.customerId&&a.asset&&a.status==='PENDING'&&a.parties?.length===2);if(!a)throw Error('Select a pending asset application with recorded guarantors');}
 else if(loanId&&!state.loans.some(l=>l.id===loanId&&l.customerId===input.customerId))throw Error('Loan does not belong to customer');
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
 requirePermission_(actor_(),'documents.write');const {root,t}=documentContext_();
 const current=replayJournal_(journalRows_(journalSheet_()));if(!current.customers.some(c=>c.id===input.customerId)||(!guarantorStatement&&loanId&&!current.loans.some(l=>l.id===loanId&&l.customerId===input.customerId)))throw Error('Customer or loan no longer available');
 if(guarantorStatement){const latest=replayJournal_(journalRows_(journalSheet_()));if(!latest.applications.some(a=>a.id===loanId&&a.customerId===input.customerId&&a.asset&&a.status==='PENDING'&&a.parties?.length===2))throw Error('Application no longer available for guarantor upload');}
 const existing=documentRows_(t).find(r=>r[0]===input.id);
 if(existing){if(existing[1]!==input.customerId||existing[2]!==loanId||existing[3]!==input.category||existing[4]!==input.name||existing[9]!==hash)throw Error('Upload ID conflict');return {id:existing[0],duplicate:true};}
 const folders=root.getFoldersByName(input.customerId);
 const folder=folders.hasNext()?folders.next():root.createFolder(input.customerId);
 if(folders.hasNext())throw Error('Duplicate customer folders; resolve manually');
 assertPrivateDocumentFolder_(folder);
 const file=folder.createFile(Utilities.newBlob(bytes,input.mime,input.id+'_'+input.name));
 // A Drive write and Sheets write are not atomic. On uncertain register failure,
 // retain the file for owner reconciliation rather than risk deleting a registered file.
 t.appendRow([input.id,input.customerId,loanId,input.category,input.name,input.mime,bytes.length,file.getId(),new Date().toISOString(),hash]);
 SpreadsheetApp.flush();return {id:input.id,duplicate:false};
 }finally{lock.releaseLock();}
}
function setupDocuments(){requireOwner_();const lock=LockService.getScriptLock();lock.waitLock(30000);try{documentContext_();console.log('DOCUMENT VAULT READY');}finally{lock.releaseLock();}}
function testDocumentValidation(){
 let ok=0;validateDocument_('test.pdf','application/pdf',[37,80,68,70,45,49]);ok++;
 validateDocument_('test.png','image/png',[137,80,78,71,13,10,26,10]);ok++;
 validateDocument_('test.jpg','image/jpeg',[255,216,255,0]);ok++;
 for(const args of [['test.exe','application/pdf',[37,80,68,70,45]],['test.pdf','application/pdf',[1,2,3]],['=test.pdf','application/pdf',[37,80,68,70,45]]]){let rejected=false;try{validateDocument_(...args)}catch(e){rejected=true}if(!rejected)throw Error('Invalid document accepted');ok++;}
 console.log('DOCUMENT VALIDATION PASSED: '+ok);return ok;
}
