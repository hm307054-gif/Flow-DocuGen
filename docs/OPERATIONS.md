# Configuration and operating procedures

## Local installation

Run the Windows launcher or follow [the README](../README.md). Keep .flow private and outside shared or synced folders. Anyone who can copy its key and database can decrypt the records. Use disk encryption and restrict the Windows account. The app creates its own local signing certificate on first startup with a one-year validity period. Plan renewal before expiry. No automatic renewal or expiry monitoring is provided.

Only the launcher ignores custom environment settings. For npm start, set environment variables in your process. To load a file explicitly use `node --env-file=.env server/main.js`. The Compose .env file applies to Compose automatically. Keep local SQLite and Compose workspaces separate.

| Variable | Purpose |
| --- | --- |
| PUBLIC_URL | Canonical external origin, default http://localhost:4120. Exact match is required for state changes. This is embedded in all new QR codes |
| HOST, PORT | Default 127.0.0.1 and 4120. Changing the port also requires changing PUBLIC_URL |
| DATA_DIR | Private writable directory. Default .flow. Keep outside dist and public and never serve it |
| MASTER_KEY | 32 random bytes encoded as base64. Required with MongoDB. The desktop default stores a generated key on disk |
| MONGO_URL | Optional connection URI including database name. Omit to use SQLite |
| S3_BUCKET, S3_ENDPOINT, AWS_REGION | Optional private storage. Endpoint is for a compatible provider. Use a runtime workload identity with object read, write and delete only for the appropriate prefix |
| SIGNING_P12, SIGNING_PASSWORD | Path to a mounted RSA PKCS#12 file and its passphrase. Without these the development signer is used |
| RENDER_SOCKET | Unix socket for the isolated PDF worker. Omit for local subprocess mode |
| PROXY_HOPS | Only set for an exact, enforced trusted proxy topology that overwrites forwarded headers |
| NODE_ENV | production requires HTTPS PUBLIC_URL, MASTER_KEY, RENDER_SOCKET and SIGNING_P12. These checks alone do not establish readiness |

## Docker development stack

Stop the desktop app first. Use Linux containers with Docker Compose v2. The following commands create new secrets if .env does not exist and start the local stack.

```sh
node scripts/compose-setup.js
docker compose config --quiet
docker compose up --build -d
docker compose ps
docker compose down
```

Do not remove volumes unless intentionally discarding their data. MongoDB initializes its database user only on first creation. Keep .env with the corresponding volumes in a secure vault. The compose file binds the API to host loopback and does not publish MongoDB or renderer ports. It uses private disk objects by default. Changing storage providers requires migrating existing objects.

## Deployment gates

This project is a single-instance demonstration. SQLite uses an exclusive writer. MongoDB stores one encrypted snapshot with revision checks. Do not run multiple API replicas or simultaneous workers. Every mutation serializes the state. The 15 MB state ceiling is shared across organizations. Monitor size and migrate to indexed per-tenant collections, transactional jobs and external rate limits before sustained use. No automatic migration is included. Rendering and deletion span separate storage systems. After a crash, reconcile pending jobs and orphaned files against records and backups.

Before internet exposure, validate Compose in the target runtime, test the object store, use a verified hostname and an HTTPS gateway with TLS 1.2 or newer, enforce request limits at the gateway and prevent direct API access. Remove bearer links and invite paths from access logs. Use a controlled registration and issuer vetting process. Provide verified email ownership, secure recovery, a signing credential acceptable to recipients, restricted internal database access, managed secrets and independent security review. Keep dependency lockfiles, run scans, verify backup restoration and set alert destinations. Never expose the Node development server or local signer publicly.

## Backup drill

For the default local workspace only, stop Flow DocuGen. Set FLOW_BACKUP_PASSWORD using a password manager or a masked prompt. Store the password separately. These PowerShell commands create a password-protected archive and restore it to a fresh directory without overwriting .flow.

```powershell
$secret = Read-Host 'Backup password (16 or more characters)' -AsSecureString
$env:FLOW_BACKUP_PASSWORD = [System.Net.NetworkCredential]::new('', $secret).Password
npm.cmd run backup -- create workspace.flowbackup
npm.cmd run backup -- restore workspace.flowbackup restored-check
Remove-Item Env:FLOW_BACKUP_PASSWORD
```

Keep a secure offline copy. The utility reads the entire archive in memory. It is intended for small installations. It includes the local master key and signer. Do not share an archive, restored directory, or .flow. To test recovery, set DATA_DIR to the restored folder and use npm start with the original origin. Check a known PDF, login and revocation record. Restore only trusted backups. Invalidate sessions, invitations and outstanding links after disaster recovery and reconcile revocations made after the backup date before reopening access.

For MongoDB and S3, quiesce the API and use coordinated database and object snapshots. Retain the corresponding key versions and certificate material separately. This path requires a provider-specific recovery drill.

## Retention and response

- The organization owns document retention. Revoke and delete when a file is no longer needed. The default has no automatic PDF expiry. Remove obsolete templates and members manually.
- Audit entries are trimmed on new events to 90 days or 5,000 entries across the instance, whichever is smaller. Queue history is trimmed after 30 days on later submissions. Expired sessions and invites are rejected immediately and pruned during subsequent creations. Backups may retain deleted data until separately purged. Establish a documented backup expiry schedule.
- A suspected incident should be assigned to an owner. Record the affected time window, request IDs, tenants and document IDs. Preserve restricted copies of relevant logs. Avoid placing credentials or PDF contents in tickets.
- Contain exposure by taking the affected service offline, revoking affected files and sessions and disabling compromised identities. Replace affected storage and signing credentials and contact the certificate issuer if applicable. Reissue affected PDFs and notify recipients through verified channels.
- Key rotation must preserve the original encryption key until records, signer and objects have been authenticated, decrypted and re-encrypted under the replacement key in an offline migration. Simply replacing MASTER_KEY breaks access. A migration tool is not included. Verify counts, file digests and a restore before retiring the prior key. Never reuse credentials from a compromised deployment.
- Fix and retest, review reporting obligations with the appropriate owner and document any remaining exposure. Follow the [disclosure policy](../SECURITY.md).
