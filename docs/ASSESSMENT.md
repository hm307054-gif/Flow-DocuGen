# Local security assessment and delivery record

## Executive summary

The Windows development build passed functional, role isolation, integrity, backup and browser checks. These results cover a single local installation and temporary test data. They do not constitute independent penetration testing, regulatory certification, external issuer verification or approval for a public launch.

## Personal templates

The Custom tab build passed all 41 Node tests and the Chrome workflows. The personal template test verified that an issuer's draft remained private from a second account with workspace admin rights. The other account could not list, edit, remove or use it. The test covered version conflicts, queued PDF preservation, sign-out and sign-in, and deletion without losing issued documents. Chrome created, edited, reloaded and used a personal template for CSV issuance. Automated accessibility checks passed 11 screen states including the Custom page and editor.

## Template library expansion

The expanded library passed 40 automated tests. The catalog check covers unique identifiers and names, sample values, allowed fields, template syntax and six built-ins per category. Every template was rendered and checked for merged text, a watermark, generic metadata and a QR code that resolves to the expected verification URL. The Chrome exercise checked category counts with and without a custom certificate, field search, sample CSV download and reimport, design preservation when copying a template, and mobile issuance of an internship certificate.

## Earlier extended QA results · 22 December 2026

The build completed with 24 passing Node tests, zero failures and zero skipped tests. The longer exercises below run separately from that count. They used synthetic users and isolated data directories. The saved desktop installation was checked for an existing admin role and an HTTP 200 response without logging in as the owner.

| Exercise | Observed result |
| --- | --- |
| Interrupted batch | Restarted with 24 of 25 rows pending. Completed all 25 with unique IDs, unique digests and a quota charge of 25. Each downloaded PDF matched its saved digest and expected QR destination |
| Real elapsed time | An existing download link stopped working after five minutes. A new link worked. After ten minutes the original access token was denied, the refresh token rotated and all 25 documents remained available |
| Multiple browsers and sessions | Headless Chrome and Edge completed the basic workflow and expanded checks. Two tabs renewed a shared session. Other sessions lost access after a password change or MFA enrollment |
| Roles and CSV | Tested clipboard invitations, member removal, viewer masking, issuer permissions, custom template removal, missing fields, extra columns, incomplete rows and bulk limits |
| Documents | Read text, accented names, watermarks, metadata and QR codes from all three layouts. Confirmed single-page output with a wide title, name and body. Corrected a test that counted random ID letters as body text |
| Failure handling | Checked invalid settings, unavailable renderer, wrong key, missing signer, conflicting local database writer, transaction rollback, damaged backup and duplicate signup. Verified stored records remained recoverable |
| Accessibility | No automated violations reported across nine tested states in Chrome or Edge. Dashboard overflow checks covered 320, 375, 680, 768, 941, 1024 and 1280 pixel viewport widths |

The timed lifecycle exercise began before the final interface adjustments. The shorter application tests and browser regression suites ran against the updated code. To repeat the full sequence, use `npm run test:deep`. The timed portion alone takes over ten minutes. To repeat browser checks in Edge on Windows, set `$env:CHROME_CHANNEL='msedge'` in PowerShell before `npm run test:ui`.

## Evidence

| Check | Result and scope |
| --- | --- |
| UI build | Vite compiled the production bundle. A non-blocking Lucide module directive warning appeared |
| Input and template safety | Built-in syntax accepted. Unsupported helpers, path expressions, markup, raw output notation and reserved property names rejected |
| Renderer and SSRF controls | Code review confirmed no resource fetching API in the layout. The worker checks its Node permissions at startup. Local renders passed. No live network isolation assessment or container test was performed |
| Identity | Cross-origin state changes rejected. TOTP enrollment and login, refresh rotation, stale refresh rejection, logout and lockout tested |
| Tenant and role boundaries | Another organization could not use a private template, create a link for the document or revoke it. A viewer could not issue documents or create download links. Masked recipient checked |
| Queue | Daily per-organization limit, UTC day boundaries, pending job limit, oversized batches and missing fields tested. Chrome issued two rows from one CSV |
| PDF | All three layouts generated. OpenSSL CMS verification of the signed byte ranges passed with chain verification disabled. Password mode rejected an incorrect password and opened with the correct password |
| QR and file match | PDF.js rendered the downloaded PDF. jsQR decoded the URL and the browser test compared it with the verification page. Original and modified copies yielded different results |
| Delivery | An altered link was rejected. Revoking a file invalidated an existing link. Deletion removed its record and object. After a real five-minute wait the original link returned 403 and a fresh link worked |
| At-rest data | An encrypted record survived restart. Object changes failed authentication. The local archive restored records and a file, and rejected the wrong password |
| Integration | Temporary MongoDB 8.3.16 persisted and reloaded records. A second test restarted the API with MongoDB and local objects, reused the session and download link, checked the PDF digest and QR, then revoked the document. An HTTP test double checked S3 object writes, reads, encrypted contents and deletion. No live cloud account was used |
| Browser | Chrome passed signup, issuance, verification, file download, template creation, import, sharing, revocation, security history, mobile width and returning login |
| Dependencies | npm audit reported zero known vulnerabilities at the local check. A CycloneDX inventory was generated. This result changes as advisories are published |

### Findings addressed during development

1. The initial metadata scrub removed the required creation date. The renderer now adds a generic title and date. All three layouts subsequently rendered.
2. Font subset imports failed the initial build. The app now imports the packaged font CSS and serves font assets locally without data URL inlining. Chrome and build checks passed.
3. The initial mobile table hid controls outside the viewport. Document rows now stack on narrow screens. The 390-pixel screenshot was reviewed.
4. A Windows font-directory separator initially prevented PDF reading in the test suite. The test now supplies the required trailing slash. Password validation and QR extraction passed.
5. Copying the invitation link submitted its parent form a second time. The copy button now has an explicit non-submit type. Browser checks confirm a single invitation request and successful clipboard transfer.
6. The public portal retained an earlier match after an ID change and an open page could miss a subsequent revocation. Changing IDs clears the old result. Each file comparison rechecks the current public record after local hashing. Late responses are ignored. Results reflect the last check and are not continuously monitored.
7. Account creation accepted a password made entirely of spaces. New registrations and password changes now reject it. A password change verifies the current password, rotates the session and invalidates other sessions.
8. Templates could be saved with more explicit lines than the renderer allows. Save-time limits and clearer editor guidance catch this earlier. The renderer reduces font size down to 10 points if required for wide text.
9. Automated accessibility checks found preview text contrast and template label inconsistencies. The preview labels are darker and the document mockup is separated from the interactive button. Nine screen states were checked with axe WCAG 2.0/2.1 A and AA tags. Manual assistive technology testing is still needed.
10. Startup failures could leave database handles open. Cleanup now runs on configuration and decryption errors. Tests reopen the same database with the correct key after an invalid key, second writer and missing signing certificate.

## Control mapping and limits

| Area | Implemented evidence | Remaining work |
| --- | --- | --- |
| OWASP access control and identity | Role middleware, scoped lookups, MFA option, expiring sessions, refresh rotation and tests | Independent review of every route, mailbox proof and identity recovery |
| Injection and SSRF | Plain-text parser, schema validation, no HTML evaluation, text-only PDF renderer | Validate deployment isolation and perform authorized independent testing |
| Cryptography and integrity | Authenticated storage, signed PDFs, expiring links and browser-side comparison | Managed signing keys, trust-chain verification, certificate renewal and key migration |
| Configuration and supply chain | Helmet, exact origin checks, no cross-origin API grant, non-root Compose design, npm lockfile, auditing, CI configuration | Exercise Docker, Trivy, HTTPS gateway, OWASP ZAP baseline and CI in a Linux environment |
| Monitoring and recovery | In-app alerts, access history, request IDs and tested local backups | External alerting, tamper-resistant logs, storage reconciliation and disaster recovery exercise |
| Privacy safeguards | Masked public recipients, restricted downloads, deletion and a retention guide | Data inventory, lawful basis, notices, access requests, retention decisions and review for the intended jurisdiction |
| Electronic signature considerations | Issuance record, PDF signature and file integrity evidence | Legal review, party identity, intent, consent, qualified timestamps and evidence retention where required |

## Release decision

Suitable for a local demonstration with synthetic information. Keep real customer data and public hosting out of scope until the open gates are resolved. A formal penetration test report can only be completed after authorized testing and retesting. Record owner, scope, environment, findings, severity, remediation evidence and retest dates at that time.

Run npm run check, npm run smoke, npm run test:mongo and npm audit to reproduce the local checks. Browser screenshots are generated under artifacts and excluded from the source archive. See [operations](OPERATIONS.md) for deployment conditions.
