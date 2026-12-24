# Security design and verification specification

## Scope

An organization issues a PDF and keeps a record that a recipient can look up without an account. The service signs a generated file on behalf of the installation. It does not enroll qualified signers, verify an organization's legal identity or capture a contracting party's consent.

## Data flow

```mermaid
flowchart LR
    U[Workspace browser] -->|Same-origin JSON| A[Express API]
    A -->|Preview ticket, IDs and date| U
    U -->|Draw and view draft PDF locally| U
    A -->|Account, tenant and role checks| Q[Validated queue]
    Q -->|One text record| R[Restricted PDFKit renderer]
    R -->|PDF with optional QR and watermark| S[Signing or password mode]
    S --> H[SHA-256 of final bytes]
    H -->|Encrypted PDF| O[(Local objects or private S3)]
    H -->|Encrypted records| D[(SQLite or MongoDB)]
    A --> D
    A -->|Short-lived link| U
    P[Recipient browser] -->|Verification ID| A
    A -->|Masked record and fingerprint| P
    P -->|Local comparison| P
    P -->|Valid download link| A
    A --> O
```

The browser, API, renderer, object storage and public recipient are separate trust boundaries. Source CSV parsing occurs in the browser. The API validates each row again. Passwords for PDF encryption and merge values can exist in the encrypted queue while pending. Each completed row is dropped and the job password and template are cleared after the last row. Generated files may contain personal information by design.

## Preview and issuance

Opening the generation form requests a preview ticket. The server binds a random job ID to the user, workspace, public origin and UTC day with an HMAC. It derives one 128-bit document ID for each possible CSV row. The request carries no document contents and creates no issuance record. The browser renders drafts with the same PDFKit drawing code as the isolated worker, then displays the page with PDF.js and locally bundled fonts. Gallery and editor samples use a sample ID and link to the verification form.

On submission, the server verifies the ticket, rejects reuse inside the serialized queue update, and derives the row IDs again. An expired ticket prompts a new preview. The entire batch uses the queue submission date, even if work continues after midnight. Only the server produces the signed or password-protected file and registers its digest. The preview cannot serve as evidence of issuance.

## Renderer hardening report

Only simple double-brace tokens are recognized. A fixed grammar and own-property lookup replace the proposed general Handlebars engine. Data is merged once as text. HTML, helpers, expressions and nested property paths have no execution mechanism. React renders text without HTML insertion. The PDFKit layout uses text and vector drawing commands. It has no browser, script evaluation, fetch step, HTML parser, external assets, user-selected filenames or URL loading feature.

The worker receives a bounded record over stdin, with a minimal environment and no signer, database or service credentials. Node permissions allow reading installed modules and the renderer entry. It refuses to proceed with network, write, child or worker permissions. The API caps output at 3 MB and applies a 15-second timeout. V8 old space is limited to 128 MB. The worker accepts a server-generated public URL solely as QR text. Output metadata is built from a fixed title and creation date. Signature metadata identifies Flow DocuGen and the signing certificate.

Compose adds a separate non-root, network-disabled renderer with a read-only root filesystem, a Unix socket, dropped capabilities, no privilege escalation, Docker's default seccomp policy and resource limits. The API mounts the socket directory read-only. A socket health check only confirms the path exists. The CI definition includes a separate rendering check. Local Node permission flags reduce accidental access but cannot contain malicious dependencies. Container isolation is unverified locally.

## Verification protocol

1. Use the server-derived 128-bit identifier from the preview, or generate a random one for a request without a preview ticket. Always print the ID in readable text. When the QR option is enabled, encode the configured origin plus /verify/{id} into the code. Turning it off omits the code and caption while retaining manual lookup and exact-file verification. Draw the PDF and optional watermark before signing.
2. For signed output, add a placeholder and sign the final byte ranges with an RSA PKCS#12 credential. For password output, PDFKit encrypts the file. Hash the exact distributed bytes and encrypt them for storage.
3. GET /api/public/{id} exposes the ID, self-reported issuer, masked recipient, type, issue time, revocation timestamp, signature-mode flag and SHA-256 digest. Unknown or deleted records return 404. There is no public search endpoint. The public record does not authorize a download.
4. The verifier hashes the selected PDF on the device. Any change produces a mismatch. A revoked document remains revoked even if the bytes match. QR-only lookup confirms an issuance record, not the file in hand. The verifier does not independently validate certificate trust. Use a capable PDF reader for that.
5. Signed download links contain a document ID, five-minute deadline, random nonce and HMAC. The server checks authorization at issuance, verifies the MAC and current revocation state at download, checks stored bytes and logs the access. Treat the complete link as a bearer credential.

## Threat model

| Risk | Control | Residual exposure |
| --- | --- | --- |
| Cross-organization requests | Server-scoped lookups and role checks, signed links | An authorized issuer can intentionally share a file |
| Copied QR or altered PDF | Final-byte comparison, revocation, digital signatures | A look-alike website or dishonest self-registered issuer can mislead people |
| Unsafe templates and remote content | Literal fields and isolated text renderer | Parser and dependency defects still require patching |
| Account theft | bcrypt, optional TOTP, session revocation, lockout | No mailbox verification or recovery flow |
| Excessive batch load | Record, job, size, process and daily limits | Public workspace signup and per-process limits need gateway controls |
| Storage theft | AES-256-GCM and per-purpose key derivation | The default local key is beside the data. Machine compromise may expose both |
| Service or signing-key compromise | Encrypted local signer, external credential option, audit records | An API compromise can affect all tenants. Logs are not immutable |
| Public privacy | Random identifiers, masked name and no public file endpoint | A shared ID reveals limited record metadata and permits file comparison |
