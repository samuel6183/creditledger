// Development only. Upload synthetic documents, never real identity or financial records.
const CUSTOMER_PHOTO_TYPES=['Borrower photo','Business photo','Next of kin 1 photo','Next of kin 2 photo','Next of kin 3 photo','Next of kin 4 photo'];
const DOCUMENT_TYPES=[...CUSTOMER_PHOTO_TYPES,'National ID','Passport','Loan agreement','M-Pesa statement','Bank statement','Valuation report','Logbook','Insurance','Guarantor document','Guarantor 1 M-Pesa statement','Guarantor 2 M-Pesa statement','Payslip','Other'];
const DOCUMENT_HEADERS=['document_id','customer_id','loan_id','category','file_name','mime_type','bytes','drive_file_id','uploaded_utc','sha256'];
function documentContext_(){
 const env=storageEnvironment_(),rootId=env.folder,dbId=env.db;
 if(!rootId||!dbId)throw Error('Set DOCUMENTS_FOLDER_ID and DATABASE_ID in Script Properties');
 const root=DriveApp.getFolderById(rootId);
 assertPrivateDocumentFolder_(root);
 assertPrivateDatabase_(dbId);
 const db=SpreadsheetApp.openById(dbId);
 const t=db.getSheetByName('Documents')||db.insertSheet('Documents');
 if(!t.getLastRow()){t.appendRow(DOCUMENT_HEADERS);t.setFrozenRows(1);}
 if(JSON.stringify(t.getRange(1,1,1,10).getValues()[0])!==JSON.stringify(DOCUMENT_HEADERS))throw Error('Documents schema mismatch');
 return {root,t,db,env};
}
function assertPrivateDatabase_(id){return assertPrivateFile_(DriveApp.getFileById(id));}
function assertPrivateFile_(f){const owner=f.getOwner(),me=Session.getEffectiveUser().getEmail();if(!owner||!me||normalizeEmail_(owner.getEmail())!==normalizeEmail_(me)||f.getSharingAccess()!==DriveApp.Access.PRIVATE||f.getEditors().some(u=>normalizeEmail_(u.getEmail())!==normalizeEmail_(me))||f.getViewers().length)throw Error('Use an owner-only private database');}
function assertPrivateDocumentFolder_(folder){
 const owner=folder.getOwner(),me=Session.getEffectiveUser().getEmail();
 if(!owner||owner.getEmail().toLowerCase()!==me.toLowerCase()||folder.getSharingAccess()!==DriveApp.Access.PRIVATE||folder.getEditors().some(u=>u.getEmail().toLowerCase()!==me.toLowerCase())||folder.getViewers().length)throw Error('Use an owner-only private document folder');
}
function documentRows_(t){const last=t.getLastRow();return last>1?t.getRange(2,1,last-1,10).getValues():[];}
function validateDocument_(name,mime,bytes){
 if(typeof name!=='string'||!name.trim()||name.length>150||/[\\/\x00-\x1f]/.test(name)||/^[=+@-]/.test(name.trim()))throw Error('Invalid file name');
 if(!bytes.length||bytes.length>5*1024*1024)throw Error('Maximum file size is 5 MB');
 const b=bytes.slice(0,8).map(x=>x&255),ext=name.split('.').pop().toLowerCase();
 const pdf=mime==='application/pdf'&&ext==='pdf'&&b.slice(0,5).join(',')==='37,80,68,70,45';
 const jpg=mime==='image/jpeg'&&['jpg','jpeg'].includes(ext)&&b.slice(0,3).join(',')==='255,216,255';
 const png=mime==='image/png'&&ext==='png'&&b.slice(0,8).join(',')==='137,80,78,71,13,10,26,10';
 if(!pdf&&!jpg&&!png)throw Error('Only PDF, JPEG and PNG files with matching signatures are accepted');
}
function documentRegisterView_(rows,customerId){return rows.filter(r=>!customerId||r[1]===customerId).map(r=>({id:r[0],customerId:r[1],loanId:r[2],category:r[3],name:r[4],mime:r[5],bytes:r[6],uploaded:String(r[8])}));}
function listDocuments(customerId){
 requirePermission_(actor_(),'documents.read');const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{const {t}=documentContext_();return documentRegisterView_(documentRows_(t),customerId);}finally{lock.releaseLock();}
}
function documentUploadTarget_(state,customerId,loanId,guarantorStatement){if(!state.customers.some(c=>c.id===customerId))throw Error('Customer not found');if(guarantorStatement){if(!state.applications.some(a=>a.id===loanId&&a.customerId===customerId&&a.asset&&a.status==='PENDING'&&a.parties?.length===2))throw Error('Select a pending asset application with recorded guarantors');}else if(loanId&&!state.loans.some(l=>l.id===loanId&&l.customerId===customerId))throw Error('Loan does not belong to customer');return true;}
function uploadDocument(input){
 requirePermission_(actor_(),'documents.write');
 if(!input||!/^doc-[a-zA-Z0-9_-]{8,100}$/.test(input.id)||!DOCUMENT_TYPES.includes(input.category)||typeof input.base64!=='string'||input.base64.length>7000000)throw Error('Invalid upload request');
 const bytes=Utilities.base64Decode(input.base64);validateDocument_(input.name,input.mime,bytes);
 const hash=Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,bytes).map(x=>('0'+(x&255).toString(16)).slice(-2)).join('');
 const loanId=input.loanId||'',guarantorStatement=GUARANTOR_STATEMENT_TYPES.includes(input.category);
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try{
 const actor=actor_();requirePermission_(actor,'documents.write');requirePermission_(actor,'customers.read');
 const {root,t,db}=documentContext_();
 const journal=db.getSheetByName('CommandJournal');if(!journal)throw Error('Journal missing');
 const current=replayJournal_(journalRows_(journal));documentUploadTarget_(current,input.customerId,loanId,guarantorStatement);
 const register=documentRows_(t);
 if(CUSTOMER_PHOTO_TYPES.includes(input.category))validateCustomerPhoto_(current,input,loanId);
 const existing=register.find(r=>r[0]===input.id);
 if(existing){if(existing[1]!==input.customerId||existing[2]!==loanId||existing[3]!==input.category||existing[4]!==input.name||existing[5]!==input.mime||Number(existing[6])!==bytes.length||existing[9]!==hash)throw Error('Upload ID conflict');return {id:existing[0],duplicate:true,...(actor.permissions.includes('documents.read')?{documents:documentRegisterView_(register,input.customerId)}:{})};}
 const folders=root.getFoldersByName(input.customerId);
 const folder=folders.hasNext()?folders.next():root.createFolder(input.customerId);
 if(folders.hasNext())throw Error('Duplicate customer folders; resolve manually');
 assertPrivateDocumentFolder_(folder);
 const file=folder.createFile(Utilities.newBlob(bytes,input.mime,input.id+'_'+input.name));
 // A Drive write and Sheets write are not atomic. On uncertain register failure,
 // retain the file for owner reconciliation rather than risk deleting a registered file.
 const row=[input.id,input.customerId,loanId,input.category,input.name,input.mime,bytes.length,file.getId(),new Date().toISOString(),hash];t.appendRow(row);
 SpreadsheetApp.flush();register.push(row);return {id:input.id,duplicate:false,...(actor.permissions.includes('documents.read')?{documents:documentRegisterView_(register,input.customerId)}:{})};
 }finally{lock.releaseLock();}
}
function setupDocuments(){requireOwner_();actor_();const lock=LockService.getScriptLock();lock.waitLock(30000);try{documentContext_();console.log('DOCUMENT VAULT READY');}finally{lock.releaseLock();}}
function testDocumentValidation(){
 let ok=0;validateDocument_('test.pdf','application/pdf',[37,80,68,70,45,49]);ok++;
 validateDocument_('test.png','image/png',[137,80,78,71,13,10,26,10]);ok++;
 validateDocument_('test.jpg','image/jpeg',[255,216,255,0]);ok++;
 for(const args of [['test.exe','application/pdf',[37,80,68,70,45]],['test.pdf','application/pdf',[1,2,3]],['=test.pdf','application/pdf',[37,80,68,70,45]]]){let rejected=false;try{validateDocument_(...args)}catch(e){rejected=true}if(!rejected)throw Error('Invalid document accepted');ok++;}
 console.log('DOCUMENT VALIDATION PASSED: '+ok);return ok;
}

 // Confidential downloads via authenticated RPC; never grant Drive sharing.
 function documentDownloadRecord_(rows,id,customerId){if(typeof id!=='string'||!/^doc-[A-Za-z0-9_-]{8,100}$/.test(id)||typeof customerId!=='string'||!/^C[1-9][0-9]*$/.test(customerId))throw Error('Invalid document selection');const matches=rows.filter(r=>r[0]===id);if(matches.length!==1||matches[0][1]!==customerId)throw Error('Document not found');return matches[0];}
 function downloadCustomerDocument(id,customerId){
 const lock=LockService.getScriptLock();lock.waitLock(30000);try{
 const actor=actor_();requirePermission_(actor,'documents.read');requirePermission_(actor,'customers.read');
 if(storageEnvironment_().mode!=='TEST')throw Error('Document download pilot is TEST only');
 const {root,t}=documentContext_(),r=documentDownloadRecord_(documentRows_(t),id,customerId);
 const file=DriveApp.getFileById(r[7]);assertPrivateFile_(file);const parents=file.getParents();let valid=false;
 while(parents.hasNext()){const parent=parents.next();if(parent.getName()!==customerId)continue;assertPrivateDocumentFolder_(parent);const ancestors=parent.getParents();while(ancestors.hasNext())if(ancestors.next().getId()===root.getId())valid=true;}
 if(!valid)throw Error('Document outside customer vault');const bytes=file.getBlob().getBytes();validateDocument_(r[4],r[5],bytes);
 const hash=Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,bytes).map(x=>('0'+(x&255).toString(16)).slice(-2)).join('');
 if(bytes.length!==Number(r[6])||hash!==r[9])throw Error('Document integrity check failed');
 console.log(JSON.stringify({event:'DOCUMENT_DOWNLOAD',actor:actor.email,documentId:id,customerId,utc:new Date().toISOString()}));
 return {name:r[4],mime:r[5],base64:Utilities.base64Encode(bytes)};
 }finally{lock.releaseLock();}
 }
 function testDocumentDownloadControls(){requireOwner_();let n=0;const check=x=>{if(!x)throw Error('Download control '+(n+1));n++},deny=f=>{let b=false;try{f()}catch(e){b=true}check(b)};const row=['doc-fixture001','C1','','Other','test.pdf','application/pdf',6,'privatefile','2026-01-01','hash'];check(documentDownloadRecord_([row],row[0],'C1')===row);deny(()=>documentDownloadRecord_([row],row[0],'C2'));deny(()=>documentDownloadRecord_([row,row],row[0],'C1'));deny(()=>documentDownloadRecord_([row],'privatefile','C1'));deny(()=>documentDownloadRecord_([],row[0],'C1'));deny(()=>documentDownloadRecord_([row],row[0],'../C1'));console.log('DOCUMENT DOWNLOAD CONTROLS PASSED: '+n);return n;}

function testDocumentPerformanceControls(){requireOwner_();let n=0;const check=x=>{if(!x)throw Error('Document performance control '+(n+1));n++},deny=f=>{let b=false;try{f()}catch(e){b=true}check(b)};const state={customers:[{id:'C1'},{id:'C2'}],loans:[{id:'L1',customerId:'C1'}],applications:[{id:'A1',customerId:'C1',asset:{},status:'PENDING',parties:[{},{}]}]};check(documentUploadTarget_(state,'C1','',false));check(documentUploadTarget_(state,'C1','L1',false));deny(()=>documentUploadTarget_(state,'C2','L1',false));deny(()=>documentUploadTarget_(state,'C3','',false));check(documentUploadTarget_(state,'C1','A1',true));deny(()=>documentUploadTarget_(state,'C2','A1',true));deny(()=>documentUploadTarget_(state,'C1','L1',true));const rows=[['doc-fixture001','C1','','Other','test.pdf','application/pdf',6,'private1','2026-01-01','hash'],['doc-fixture002','C2','','Other','test.pdf','application/pdf',6,'private2','2026-01-01','hash']];const view=documentRegisterView_(rows,'C1');check(view.length===1&&view[0].customerId==='C1');check(!('url' in view[0])&&!('drive_file_id' in view[0]));check(documentRegisterView_(rows,'C2').length===1);console.log('DOCUMENT PERFORMANCE CONTROL TESTS PASSED: '+n);return n;}

function validateCustomerPhoto_(state,input,loanId){if(loanId||!['image/jpeg','image/png'].includes(input.mime))throw Error('Photos must be customer-level JPEG or PNG');const c=state.customers.find(x=>x.id===input.customerId);if(!c)throw Error('Customer not found');const m=/^Next of kin ([1-4]) photo$/.exec(input.category);if(m&&!c.kinContacts?.some(k=>k.slot===Number(m[1])&&k.consent===true))throw Error('Save consenting contact details before uploading their photo');return true;}
function testCustomerPhotoControls(){requireOwner_();let n=0;const check=x=>{if(!x)throw Error('Photo check '+(n+1));n++},deny=f=>{let b=false;try{f()}catch(e){b=true}check(b)},s={customers:[{id:'C1',kinContacts:[{slot:1,consent:true}]}]},v={customerId:'C1',category:'Next of kin 1 photo',mime:'image/jpeg'};check(validateCustomerPhoto_(s,v,''));check(validateCustomerPhoto_(s,{...v,category:'Borrower photo'},''));deny(()=>validateCustomerPhoto_(s,{...v,category:'Next of kin 2 photo'},''));deny(()=>validateCustomerPhoto_(s,{...v,mime:'application/pdf'},''));deny(()=>validateCustomerPhoto_(s,v,'L1'));deny(()=>validateCustomerPhoto_(s,{...v,customerId:'C2'},''));console.log('CUSTOMER PHOTO TESTS PASSED: '+n);return n;}
