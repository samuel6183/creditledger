# Production readiness and release guide

## Understand the environments
| Stage | Purpose | Evidence needed |
|---|---|---|
| Local learning | Run notebooks and synthetic examples | All cells execute and assertions pass |
| Automated test | CI on every change | Independent clean runner succeeds |
| Staging | Production-like isolated dependencies, controlled data | Integration, authorization, recovery, load and user acceptance |
| Production | Authorized users and real approved data | Signed release decision, verified deployment, monitoring and rollback |

A green test is necessary, not sufficient. Production requires real infrastructure, owners, permission, privacy and security checks, documented service limits and a rollback. The notebook neither deploys nor grants production access. Never put secrets or private data into source control. The application owner sets and records concrete acceptance thresholds; without measurements or authorization the gate remains open.

## Current boundary
Apps Script lending system, separate test and live installations described in code. The current deployed company, identity settings, test mode and actual journal have not been inspected on this turn.

## Project-specific promotion steps
1. Never run notebook code against real customer sheets. Verify owner/installation ID, deployed version, manifest, storage location, and separate TEST from LIVE. Use existing installation documentation to copy into a private staging Apps Script project.
2. Back up command journal, configuration and documents with authorized owner; test replay/restore in a different isolated installation. Reconcile all principal, cash and fee totals.
3. Run lifecycle, approval routing, affordability, reporting, reversals and release control tests against synthetic customers. Test permissions for loan officer, approver, cashier, accountant, auditor and administrator. Verify maker-checker, correct employee assignment, approval notes, data access boundaries and duplicate receipt protection.
4. Obtain owner approval for current fee terms, term/interest, penalties, registration, correction/reversal rules and data protection. Verify invitation and actual production identity; do not weaken authentication or remove test protections to disguise a prototype.
5. Stage with an approved test customer; reconcile trial balance and PAR report. Perform owner-controlled versioned Apps Script deploy with a documented rollback. Reconcile daily and use compensating reversals for mistakes; never erase journal history. Do not deploy code changes over a live user installation without a verified backup and acceptance.

## Monitoring and rollback
Unbalanced entries, principal-versus-schedule difference, fee receipts vs recorded terms, overdue PAR, duplicate payments, failed approvals, authentication, backup age and session errors. On incident halt financial actions, preserve audit records, restore only to a separate instance, and obtain owner authorization before controlled recovery.

## Release sign-off (not yet granted by this guide)
- [ ] Data owner and use authorization
- [ ] Dependency and deployment review
- [ ] Isolated integration and failure-path acceptance
- [ ] Security and privacy assessment proportional to system risk
- [ ] Backup and restoration tested
- [ ] Monitoring, alert owner and rollback instructions tested
- [ ] Staging evidence recorded, production owner approves exact version
