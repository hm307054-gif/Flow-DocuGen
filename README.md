# Flow DocuGen

A local-first document issuance workspace for certificates, one-page agreements and quotations. Build a reusable template, merge a single record or CSV, then share a short-lived link. A recipient can check an issuance record and compare an original PDF in the browser.

## Start on Windows

1. Open **Start Flow DocuGen.cmd** in the project folder. Keep its terminal open during use. On a fresh checkout, the launcher installs packages and builds the interface if needed. It requires Node.js 26 with npm and an internet connection for the initial install.
2. Open [the local workspace](http://localhost:4120) if the default browser does not open. Use that exact hostname. Create an organization with a new email and a unique password of at least 12 characters. There are no default accounts.
3. Select **New document**, choose **Course completion**, enter a recipient and course, and select **Generate PDF**. Wait for the job to finish, then select the download icon.
4. Select the scan icon in Documents. Choose the downloaded PDF to compare the file locally. Try another PDF to see a mismatch.
5. For a bulk demo, choose **New document → Bulk CSV** and use [the certificate sample](examples/certificates.csv). Also included are [contracts](examples/contracts.csv) and [quotes](examples/quotes.csv). Match each sample to its built-in template.
6. Use **Ctrl+C** in the terminal to stop. Your data stays in the hidden, Git-ignored `.flow` folder.

**Local scope.** The printed QR code uses localhost by default. A phone will interpret that as the phone itself. Use the scan icon or enter the PDF ID at [Verify](http://localhost:4120/verify) on this computer. For off-device use, deploy with a stable HTTPS origin before issuing documents. Issuer names are self-declared. The generated local certificate is for testing. Do not use the sample contracts as legal advice.

## Development

Use Node.js 26.13.1 or a compatible 26.x version. npm 11 was used here. The app serves the compiled React files and API together. Rebuild after UI edits. The local launcher always uses the default SQLite configuration. Use npm start to honor custom environment variables.

```sh
npm ci
npm run build
npm start
```

| Command | Purpose |
| --- | --- |
| npm run check | Build the UI, then run component and integration tests |
| npm run smoke | Exercise the compiled application using an isolated headless Chrome profile. Screenshots go under artifacts |
| npm run test:ui | Run the PDF workflow, multi-user browser checks and automated accessibility scan on the compiled UI |
| npm run test:logos | Compare the original crop, editor, desktop and mobile previews against 18 downloaded PDFs. Checks pixels, transparency, dimensions and placement on the compiled UI. |
| npm run test:pages | Compare every pixel of each built-in template preview against the corresponding PDF downloaded through the browser. Also covers CSV rows, zoom, signatures, and password protection. |
| npm run test:pages:no-qr | Repeat the download comparisons for every built-in template and a CSV batch with the QR code hidden. |
| npm run test:lifecycle | Interrupt a 25-document batch, resume it and wait for real five-minute link and ten-minute access expiry |
| npm run test:deep | Build and run the local suite, browser checks, temporary MongoDB integration and timed lifecycle exercise |
| npm run test:mongo | Test an isolated loopback MongoDB instance. The first run downloads a large platform-specific MongoDB archive into the dependency cache |
| npm audit | Check dependencies against the configured registry |
| npm run --silent sbom | Write a CycloneDX inventory to standard output |
| node scripts/pack.js | Produce a source-only tar archive in artifacts |

The tests require OpenSSL for detached CMS checks. On Windows, Git for Windows supplies the expected executable. Set OPENSSL to override its path. The browser test defaults to Chrome. Set CHROME_CHANNEL to msedge if needed. Tests use temporary workspaces, so no sample accounts or documents appear in your actual workspace.

## Working with templates

The library has 18 built-in templates. The dashboard shows one quick pick per category. Open **Templates** to filter by category or search by name, heading, design or field. For instance, searching for `unit price` finds Product supply. The Custom filter in this library includes both your personal templates and shared workspace templates.

### Check the PDF before issuing

Choose a template and fill in its fields. **Expand preview** shows the entire page and **Zoom in** lets you inspect the details. For a bulk CSV, use the arrows to review each recipient. The template gallery and editor show sample content. The generation form substitutes your entries and shows the final ID, optional QR code and issue date. Verification becomes active once the PDF is issued.

Turn off **Show QR code** under **Issued by** to hide the code and its caption. In the template editor the switch saves a default. In **New document** it applies only to the current PDF or CSV batch. Existing templates default to showing the QR code. For a PDF without a QR code, enter the 22-character ID from its footer on **Verify document**, then select the file to confirm an exact match.

The browser draws the preview locally using the same PDF layout code as the server. Opening a preview does not use document quota. If the UTC date changes before you submit, review the refreshed page and generate again.

### Save a template for yourself

1. Select **Custom** in the sidebar. Choose a starting layout or **New template** to start with a blank page. You can also copy a design from Templates with **Edit as copy**.
2. Give the template a private name, choose a layout, heading, design and color, and type your text. Insert fields at the cursor using the field buttons or type a field such as `{{project_name}}`.
3. Select **Save template**. Use **Edit → Save changes** to update the same template. Duplicate it to keep a separate version. Selecting a preview opens the generation form.

Templates saved from the Custom page are private to your account. The general Templates editor defaults to **Only me** and offers a **Workspace** option for team copies. Previously shared templates remain shared. Personal templates have a separate limit of 100 per account. Your issued PDFs, including the printed heading and merged content, follow the existing workspace access rules. Changes to a template do not change previously issued or queued PDFs.

| Certificates | Contracts | Quotes |
| --- | --- | --- |
| Course completion | Service agreement | Project quotation |
| Event participation | Freelance project | Product supply |
| Volunteer appreciation | Mutual confidentiality | Website development |
| Internship completion | Consulting engagement | Training workshop |
| Academic achievement | IT maintenance | Graphic design |
| Professional training | Equipment loan | Repair services |

Use Templates → New template, or select the pencil on an existing design to save a copy. Choose Classic, Modern or Ribbon and customize the heading, body and accent color. Watermarks are selected at issuance. Review the generated PDF before a large batch. Contract wording is a starting point for review. Quote amounts are supplied manually, so check quantities, rates and totals before issuing.

Use **Header text** to change the name above the title. Select **Add logo** to upload a PNG, JPG or WebP image up to 5 MB. The first logo replaces the default workspace name. A custom name stays visible. Choose **Logo only** for a wide logo or **Logo and text** to put the name beside it.

Choose **Crop and resize** to trim borders or empty space. Drag the handles to select an area, drag inside it to reposition it, or open **Exact crop** for pixel values. Use **Logo size** to adjust the printed size from 25% to 130% without stretching the logo. Select **Apply changes**, then save your template or generate your document.

**Reset** restores the full image and 100% size while you edit. Only the selected area, reduced to fit 512 × 160 pixels, and the size setting are saved. To bring back an area you cropped out of an already saved template, use **Replace** and choose the original file.

Save a header in **Custom** to reuse it. Changes in **New document** apply only to the current PDF or CSV batch. The large **Document heading** always comes from the template. To change it, edit your custom template or save a copy of a built-in design.

**Issued by** is separate from the header. It defaults to the workspace name, appears in the PDF footer and on the verification page, and fills `{{issuer}}` in the body. If the names differ, the public record also identifies the workspace. Changing the printed name does not change the signing certificate or existing documents.

Tokens are plain lowercase field names like `{{course}}` and `{{project_name}}`. The first character must be a letter. Use up to 30 characters per name. Names can contain underscores and digits. Every document includes recipient. The server supplies the UTC date. Templates allow up to 12 input fields. There is no HTML, arbitrary helper, executable expression or remote image support. Text is limited to common Western Latin characters and punctuation supported by the built-in PDF fonts. Long text that cannot fit one page is rejected or recorded as a failed job.

CSV headers must exactly match all fields with no empty cells. Up to 25 records per job and 100 submitted records per workspace per UTC day, including failed items. Download the sample in the editor for a custom layout.

Signed PDFs include a digital signature. Password mode encrypts the PDF and restricts permissions instead of signing it. Both modes support an optional QR code, an optional watermark and an exact-file check. Share the password separately. A copied QR alone is insufficient evidence. A saved or optimized copy may differ from the original even if visually identical.

## Team and account controls

- Admins manage members, issue files, revoke and delete. Admins and issuers manage their own private templates, can save and remove shared templates, and can share downloads. Viewers see masked recipients and cannot generate, share or download through the workspace.
- Invite a new email from Team. Give the one-use invitation to the intended person through a verified private channel. It expires after 24 hours. No email service or mailbox ownership proof is included. A registered address belongs to one workspace.
- Enable the authenticator in Security. Store the setup secret in a secure recovery vault before finishing. No email reset, recovery codes or self-service MFA removal are provided.
- To update your password, open Security → Change password. Enter the current password and confirm a new one with at least 12 characters and no more than 72 UTF-8 bytes. This rotates your session and ends other sessions for that account.
- Revoke immediately disables new and previously shared URLs. Deleting a revoked record removes its PDF and verification entry. Copies already downloaded cannot be withdrawn.

## Engineering notes

The backend uses Express, a restricted field parser, PDFKit in a separate Node process, pdf-lib and @signpdf. Queue state and records are encrypted in SQLite locally, with a MongoDB option. Objects are encrypted separately on disk or in private S3-compatible storage. The job loop is single-process and resumes pending rows on restart. The project deliberately uses a small data model with a single encrypted state snapshot. See [deployment limits](docs/OPERATIONS.md) before hosting.

- [Architecture, threat model and verification specification](docs/DESIGN.md)
- [Configuration, backup and incident response](docs/OPERATIONS.md)
- [Security test record and control mapping](docs/ASSESSMENT.md)
- [Private vulnerability reporting](SECURITY.md)
