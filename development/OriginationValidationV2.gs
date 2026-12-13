/** V2 origination validation. Pure helpers, not public RPC endpoints.
 * Intended for a versioned command handler; does not change historical commands.
 * Synthetic records only. Do not use real ID numbers in the development journal.
 */
function clValidateRegistration_(input,existing,asOf){
 const text=(v,max=150)=>{if(typeof v!=='string'||!v.trim()||v.length>max||/^[=+@-]/.test(v.trim())||/[\x00-\x1f]/.test(v))throw Error('Invalid registration field');return v.trim();};
 const phone=v=>{if(typeof v!=='string'||! /^(?:\+254|254|0)[17]\d{8}$/.test(v))throw Error('Invalid phone');return '+254'+v.slice(-9);};
 if(!input||!Array.isArray(input.referees)||input.referees.length!==4)throw Error('Four referees required');
 if(!clCheckAge(input.dateOfBirth,asOf))throw Error('Age must be 20 to 70 inclusive');
 if(typeof input.nationalId!=='string'||!/^\d{6,9}$/.test(input.nationalId))throw Error('Invalid national ID');
 if(existing.some(c=>c.nationalId===input.nationalId))throw Error('Duplicate national ID');
 if(typeof input.kraPin!=='string'||! /^[A-Z]\d{9}[A-Z]$/.test(input.kraPin.toUpperCase()))throw Error('Invalid KRA PIN format');
 const mobile=phone(input.phone);
 const referees=input.referees.map(r=>({name:text(r.name),phone:phone(r.phone),relationship:text(r.relationship),residence:text(r.residence),landmark:text(r.landmark)}));
 if(new Set(referees.map(r=>r.phone)).size!==4||referees.some(r=>r.phone===mobile))throw Error('Distinct referee contacts required');
 const firstName=text(input.firstName),surname=text(input.surname),middleName=input.middleName?text(input.middleName):'';
 return {name:[firstName,middleName,surname].filter(Boolean).join(' '),firstName,middleName,surname,nationalId:input.nationalId,dateOfBirth:input.dateOfBirth,kraPin:input.kraPin.toUpperCase(),phone:mobile,county:text(input.county),residence:text(input.residence),landmark:text(input.landmark),physicalAddress:text(input.physicalAddress),referees};
}
function clValidateApplication_(application,customer,product,assessment,documents,policy,asOf){
 if(!customer||!Array.isArray(customer.referees)||customer.referees.length!==4||!clCheckAge(customer.dateOfBirth,asOf))throw Error('Customer registration incomplete or ineligible');
 if(!product||product.enabled!==true||!clCheckProduct(product.code,application.principal,policy.salaryCapCents))throw Error('Loan product or amount not permitted');
 const linked=documents.filter(d=>d.customerId===customer.id&&d.verified===true&&(d.applicationId===application.id||(!d.applicationId&&['National ID','KRA PIN certificate'].includes(d.category))));
 const has=type=>linked.some(d=>d.category===type);
 if(!has('National ID')||!has('KRA PIN certificate'))throw Error('Verified KYC documents required');
 if(!has('M-Pesa statement')&&!has('Bank statement'))throw Error('Verified financial statement required');
 if(product.code==='SALARY'&&!has('Payslip'))throw Error('Verified payslip required');
 if(['MICRO','MSME'].includes(product.code)&&!has('Business permit'))throw Error('Verified business permit required');
 if(!assessment||assessment.applicationId!==application.id||assessment.customerId!==customer.id||assessment.verified!==true||assessment.policyVersion!==policy.version)throw Error('Verified current assessment required');
 const quote=quoteLoan(application.principal,product.rate,product.periods,product.frequency,product.method);
 // Conservative monthly equivalent of the largest contractual instalment.
 // Fees, irregular income and additional obligations must be reviewed separately.
 const monthly=Math.ceil(Math.max(...quote.map(r=>r.totalCents))*product.frequency/12);
 const result=clAffordability(assessment.incomeCents,assessment.nonDebtExpensesCents,assessment.existingDebtCents,monthly,policy.dtiLimit,policy.bufferRatio);
 if(!result.passes)throw Error('Affordability policy not satisfied');
 return {monthlyInstalmentCents:monthly,...result};
}
function clValidateDecision_(actor,application,decision,reason){
 if(!actor||!Array.isArray(actor.permissions)||!actor.permissions.includes('loans.approve'))throw Error('Approval permission required');
 if(!application||application.status!=='PENDING'||!application.initiatorId)throw Error('Application not ready');
 if(normalizeEmail_(actor.email)===normalizeEmail_(application.initiatorId))throw Error('Maker cannot approve own loan');
 if(!['APPROVED','REJECTED','RETURNED'].includes(decision))throw Error('Invalid decision');
 if(typeof reason!=='string'||!reason.trim()||reason.length>500)throw Error('Decision reason required');
 if(decision==='APPROVED'&&(!Number.isSafeInteger(actor.limitCents)||application.principal>actor.limitCents))throw Error('Approval limit exceeded');
 return {decision,reason:reason.trim(),approverId:normalizeEmail_(actor.email)};
}
