/**
 * Additive migration for the original CreditLedger schema.
 * Install alongside the original Code.gs, not as a replacement.
 * Supersedes clInstallV1 for the original application.
 * Use only a separate test spreadsheet.
 */
const CL_EXISTING_EXTENSIONS = {
 Customers:['first_name','middle_name','surname','national_id','date_of_birth','phone','kra_pin','county','residence','landmark','physical_address','created_by'],
 Products:['minimum_cents','maximum_cents','policy_version'],
 Applications:['initiator_id','approver_id','assessment_id','approved_cents','submitted_at','approved_at','version'],
 Loans:['application_id','initiator_id','approver_id','closed_at'],
 Assets:['asset_type','plate_number','make','model','year_of_manufacture','engine_number','chassis_number','colour'],
 Schedule:['instalment_id','paid_principal_cents','paid_interest_cents','fees_cents','paid_fees_cents'],
 Payments:['provider','direction','status','idempotency_key','confirmed_at'],
 Documents:['owner_type','owner_id','application_id','uploaded_by','verification_status'],
 Audit:['reason']
};
const CL_NEW_TABLES = {
 Referees:['referee_id','customer_id','full_name','phone','relationship','residence','landmark','verified_at','verified_by'],
 Employment:['customer_id','employer','work_location','employee_number','net_salary_cents','pay_date'],
 Businesses:['customer_id','business_name','business_location','landmark','business_permit_number','business_type'],
 FamilyAddresses:['customer_id','contact_name','relationship','phone','address','landmark'],
 Guarantors:['guarantor_id','customer_id','full_name','national_id','kra_pin','phone','address','relationship'],
 Trackers:['tracker_id','asset_id','tracker_number','imei','sim_number','network','installation_status'],
 Documents:['document_id','customer_id','loan_id','category','file_name','mime_type','bytes','drive_file_id','uploaded_utc','sha256'],
 Assessments:['assessment_id','application_id','income_cents','non_debt_expenses_cents','existing_debt_cents','proposed_instalment_cents','current_dti','projected_dti','remaining_income_cents','policy_version','reviewed_by','reviewed_at'],
 Obligations:['obligation_id','assessment_id','provider','category','monthly_payment_cents','source','verification_status','external_reference'],
 Approvals:['decision_id','application_id','application_version','actor_id','decision','reason','created_at'],
 PaymentAllocations:['allocation_id','payment_id','instalment_id','principal_cents','interest_cents','fees_cents'],
 ParSnapshots:['snapshot_date','scope_type','scope_id','outstanding_principal_cents','par1_cents','par7_cents','par14_cents','par30_cents','par60_cents','par90_cents','par180_cents','par365_cents']
};
function clMigrateExistingDevelopment_() {
 requireOwner_();
 const props=PropertiesService.getScriptProperties();
 const id=props.getProperty('DATABASE_ID');
 if(!id || id!==props.getProperty('CL_TEST_SPREADSHEET_ID')) throw Error('Explicit test database configuration required');
 const lock=LockService.getScriptLock();lock.waitLock(30000);
 try {
  const ss=SpreadsheetApp.openById(id);
  const plan=[];
  const definitions=Object.assign({},TABLES,CL_NEW_TABLES);
  Object.keys(definitions).forEach(name=>{
   const base=definitions[name];
   const desired=base.concat(CL_EXISTING_EXTENSIONS[name]||[]);
   const tab=ss.getSheetByName(name);
   const width=tab?tab.getLastColumn():0;
   const current=width?tab.getRange(1,1,1,width).getDisplayValues()[0]:[];
   if(current.length && (base.some((h,i)=>current[i]!==h)||current.some(h=>!h)||new Set(current).size!==current.length)) throw Error('Unexpected existing schema: '+name);
   plan.push({name,tab,width,missing:desired.filter(h=>!current.includes(h))});
  });
  let added=0;
  plan.forEach(p=>{
   const tab=p.tab||ss.insertSheet(p.name);
   if(p.missing.length){
    const end=p.width+p.missing.length;
    if(end>tab.getMaxColumns())tab.insertColumnsAfter(tab.getMaxColumns(),end-tab.getMaxColumns());
    tab.getRange(1,p.width+1,1,p.missing.length).setValues([p.missing]);
    added+=p.missing.length;
   }
   tab.setFrozenRows(1);
  });
  SpreadsheetApp.flush();
  return {tables:plan.length,columnsAdded:added};
 } finally {lock.releaseLock();}
}
