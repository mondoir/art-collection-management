# Mondoir Collection Manager: Complete User Guide

This guide covers installation, initial setup, daily collection operations, user and role administration, imports and exports, reporting, encrypted backups, and upgrades for self-hosted installations of Mondoir Collection Manager (current source, Elastic License 2.0).

- **Demo address (availability unconfirmed):** https://collectionmanager.mondoir.com/demo/
- **Source:** [Check the revision and installation instructions](README.md#quick-start-docker-built-from-this-source)

---

## 1. Installation & First-Time Setup

Check the [system requirements](SYSTEM-REQUIREMENTS.md) first: server size, operating systems, Docker, network, and disk space.

### With the graphical wizard

1. Install and start Docker Desktop, or Docker Engine with Compose v2.
2. Verify the source as described in the README and double-click `Install-Mac.command`, `Install-Windows.bat` or `Install-Linux.desktop`. On macOS, right-click and choose Open if the system refuses the first time.
3. The wizard opens in your browser. It uses `http://127.0.0.1:18480`, or the next free port. Its link works once and expires after ten minutes. If that happens, close the window and start it again.
4. Choose a port, currency and language, then choose Install. If something fails, the wizard shows the reason. Correct it and choose Install again.
5. Copy the setup token and the backup passphrase before you close the wizard. Save the passphrase somewhere other than this computer.

The wizard needs Node.js 20 or later. Without it, the same launcher runs the script below in its window.

### From the command line

`./install.sh` on Linux, macOS or WSL2. `powershell.exe -NoProfile -File .\install.ps1` on Windows. The script checks Docker, creates `.env` with random secrets, builds and starts the containers, waits until the application is healthy and prints its address and the setup token. It takes the first free port from 8080. To choose another one for a new installation, run `MONDOIR_CM_PORT=9000 ./install.sh`.

Running it again starts the installed version and leaves `.env` and your data alone. If `.env` is lost but the database still exists, it stops: put the original `.env` back, because new secrets would lock you out.

Then open the address, enter the token and create your Super Admin account, organization name, currency and language. No license key is required. The token works once. If you did not use it, restart the application with `docker compose restart collection-manager` and run the script again to get a new one.

Media, documents and local backups are in the private Docker volume `app_data` (owner 1001, mode `0700`).

### Secure Cookies & HTTPS Reverse Proxy
In production mode (`NODE_ENV=production`), session cookies are always set with `HttpOnly`, `SameSite=Lax`, and `Secure`. Local loopback (`http://127.0.0.1:8080` / `http://localhost:8080`) is treated as a secure context by modern browsers. For any remote/LAN access, terminate TLS in front of `127.0.0.1:8080` using a reverse proxy such as Caddy or Nginx, and pass the correct `TRUST_PROXY_HOPS` to the application container through Compose (one for a single trusted proxy). See [network requirements](SYSTEM-REQUIREMENTS.md#network).

### Without Docker (developers)

```bash
pnpm install --frozen-lockfile
# Use a new, disposable development database only. Never push to an existing collection.
read -rsp 'Local development DATABASE_URL: ' DATABASE_URL; echo
export DATABASE_URL
export SESSION_SECRET="$(openssl rand -hex 32)"
pnpm --filter @workspace/db run push
pnpm --filter @workspace/api-server run build
PORT=8080 BASE_PATH=/ pnpm --filter @workspace/art-collection run build
NODE_ENV=production PORT=8080 node artifacts/api-server/dist/index.mjs
```

---

## 2. User & Role Management (RBAC)

Mondoir Collection Manager includes full multi-user role-based access control out of the box under **Administration -> Users & Roles**. Every permission is enforced server-side in `artifacts/api-server/src/lib/auth.ts`.

| Role ID | Display Name | Intended Staff | Core Capabilities |
|---|---|---|---|
| `super_admin` | **Super Admin** | Collection director, head registrar, or IT administrator | Full access to all 8 permissions: collection modules, user/role management, organization settings, API keys, translations, backups/restore, and audit logs. |
| `registrar` | **Registrar** | Museum or gallery registrar | Manages catalogue records, object entry/exit, acquisitions, accessioning, locations and movements, condition/conservation, loans, valuations, insurance, inventory audits, spreadsheet imports, and audit logs. Cannot manage users, settings, or API keys. |
| `curator` | **Curator** | Curator or cataloguer | Creates and edits artwork catalogue records, provenance, exhibitions, collection reviews, rights, and reproduction records (`canMutateCatalogue`). The same permission records movements, uploads pictures, writes emergency plans and runs the museum-format exports. Cannot log condition reports, manage loans, view confidential valuations, or view audit logs. |
| `conservator` | **Conservator** | Objects or paintings conservator | Logs condition reports, conservation treatments, and damage/loss incidents (`canLogCondition`). Read-only on catalogue records; cannot view confidential valuations or manage loans. |
| `viewer` | **Viewer** | Read-only scholar, intern, or auditor | Read-only. All 8 write and confidential permissions are disabled. Sees catalogued works, including the written provenance, and each work’s main picture. Does not see emergency plans, incident reports, other uploaded images, the source and note of private ownership entries, or a place’s building, room, shelf, security tier and notes. |

**Before you give someone a Viewer account.** Viewers see each place’s code, name and type, where each work is now and belongs, and its movement history, so name places as if Viewers will read the names. Each picture uploaded to a work becomes its main picture, which Viewers see, so do not upload a photograph there that they must not see. Curators and Conservators are staff roles: they read incident reports, emergency plans, full place details, private ownership sources and notes, and every picture. Give those roles only to people you trust with that.

A work moved to a transit area is recorded as **In Storage**, with the transit area as its location. There is no separate in-transit status.

### Exact Server-Side Permission Matrix

| Permission Flag | `super_admin` | `registrar` | `curator` | `conservator` | `viewer` |
|---|:---:|:---:|:---:|:---:|:---:|
| `canManageUsers` | Yes | No | No | No | No |
| `canManageSettings` | Yes | No | No | No | No |
| `canManageApiKeys` | Yes | No | No | No | No |
| `canMutateCatalogue` | Yes | Yes | Yes | No | No |
| `canLogCondition` | Yes | Yes | No | Yes | No |
| `canManageLoans` | Yes | Yes | No | No | No |
| `canViewValuations` | Yes | Yes | No | No | No |
| `canViewAuditLogs` | Yes | Yes | No | No | No |

**A page belongs to its sign-in.** If the same browser is signed out, signed in again (by anyone) or the role changes, open pages send nothing more, clear what they showed and ask for a reload. Unsaved typing in them is not sent. Scripts that use a staff sign-in send the `csrfToken` returned by their own sign-in as `X-CSRF-Token`, never a token read from a shared cookie store; the optional `X-Collection-Generation` header from `/api/auth/me` also refuses a change prepared before a restore.

> **Note on Public API Keys:** Headless website publishing uses scoped API keys managed under **Administration -> Publishing & API** (`canManageApiKeys`). Public API keys are programmatic read credentials and are separate from the 5 staff user roles above.

### Security Best Practices for Teams
- Create an individual account for each staff member so the **Audit Log** attributes every create, update, approval, and movement accurately.
- Never share Super Admin credentials across staff.
- **Password again:** exporting the collection, making, downloading or restoring a backup, applying an update and creating an API key ask for your password unless you signed in or entered it in the last 15 minutes. A script that uses a staff sign-in for these either signs in first, or sends `{"currentPassword": "..."}` to `POST /api/auth/confirm-password` before the action; otherwise it receives `403 REAUTH_REQUIRED`.
- Every password an administrator sets or generates must be replaced at first sign-in, before any collection data is shown.
- **Network access** on the same page limits sign-in to private or listed addresses. Check the address shown there first. If everyone is shut out, run `docker compose run --rm --no-deps -T collection-manager node /app/api/index.mjs reset-network` on the server.
- **Email** is off until a Super Admin sets it up on the **Email** page: the address of this installation, the mail server, port, encryption, user name, password and sender. **Test these settings** tries them without saving. Saving applies at once and changes nothing if any part is refused. The address of this installation is accepted only while you are using the application at that address; to use a different one, set `MONDOIR_CM_PUBLIC_URL` on the server. Changing it cancels reset links that were not yet used. **Turn email off** pauses sending and keeps the settings and password; **Remove** deletes them. The password is stored encrypted and is never shown again. A mail server entered there must have a public name and use port 25, 465, 587 or 2525; a private relay has to be allowed by the operator with `MONDOIR_CM_SMTP_PRIVATE_RELAYS=host:port`. Server variables in `.env` keep working until settings are saved on the page. With email on, the sign-in page offers **Forgot your password?** and people choose alerts under **My sessions**. Whoever controls a person's mailbox can reset that person's password.
- Users and Access shows who is recently active and each account's sessions. Limits and expiry are set there. Defaults: no limit, 7 days idle, 30 days at most, and for Super Admins 12 hours idle, 7 days at most. Everyone can review their own under **My sessions**. Your own limits are settings of this installation and are not carried by a backup, so set them again after restoring onto a new server.
- Changing a role, suspending, reactivating, resetting or removing an account, and creating a Super Admin, ask for your own password. If the account changed in the meantime, nothing happens and the screen shows its current state.

---

## Lenders and borrowers

Each lender or borrower is a record. Choose it when you draft a loan or record an arrival on loan. If
another party has the same name, record it separately and give a locality or reference that tells them
apart. Names are never merged automatically.

Loans recorded before this change name no record. Open the loan and use **Identify party**, with the
evidence you relied on. A loan cannot be activated until this is done. Past movements are not changed.

Before the works are dispatched, **Change this loan's party or site** changes that loan only. An approved
loan must then be approved again. After dispatch, return the works and record a new loan.

To correct a name or locality, use **Correct party details** on one of its loans. Loans and receipts keep
the name they were recorded with. If an open arrival was linked to the wrong loan, use **Unlink from
loan** on the receipt. It stays open and the works do not move.

Renaming a party does not change which receipts are with it. If an arrival needs a decision, the receipt
and its loan say so. **Link to loan** puts an arrival back on its loan. If the works have already gone
back, the receipt closes on the date of that return. No movement is recorded.

## Arrivals, counts and insurance periods

- **Arrival before its loan:** record the entry with the purpose Loan in and the lender's name. When the loan is activated, confirm that this receipt is its arrival. A receipt for another purpose or party is never taken over: complete it first (return or acquisition), then activate the loan.

- **Arrivals:** a condition report and a move count for the open entry receipt the object is on when you record them. Complete that receipt before issuing another for the same object.
- **Physical counts:** mark each object sighted or missing. Objects left unmarked are not reviewed, never missing, and need a reason for a partial count.
- **Insurance renewals:** each renewal is a new period that applies from its start date. Until then the earlier period is the cover. A renewal that starts before the current period ends replaces the rest of it and needs a reason. A different insurer or policy number is a new policy.
- **Order and currencies:** a period always starts after the one it replaced, however it is edited. When the currency changes, enter the amounts in the new currency, clear the deductible, or confirm that the same figures apply; nothing is converted. A record left out of order by an earlier build shows a warning and no cover until its dates are corrected. A backup with an unreadable insurance history is refused before anything is replaced.

## Disposals, shipments and insurance claims

- **Disposal:** record the approval from the work's page. A sale, transfer or return needs a recipient. State which donor or lender restrictions were checked and any conflict of interest, or that there is none. Sale proceeds are optional.
- **Second approver:** when another active Registrar or Super Admin account exists, the disposal waits on the work's page until one of them confirms it. The person who recorded it cannot confirm it, and either can withdraw it. With a single such account the disposal takes effect at once. The handover or destruction is still verified separately.
- **Shipments:** under **Institutional Registers**, record how a loan or an exit travels: carrier, courier, crates and packing list, waybill, customs reference, dates and the condition at packing and unpacking. Viewers do not see shipments.
- **Insurance claims:** under **Institutional Registers**, record a claim on a policy with the objects it covers, the incident number if there is one, the date the insurer was told, and the amounts claimed, withheld as excess and paid. Amounts are in the policy's currency. A settled, declined or withdrawn claim can no longer be changed. Only people who may see valuations see claims.

## Ownership history

On an object record, **Ownership history** holds one entry for each owner, oldest first: who, how the object passed to them, the years, the place, the source and how certain it is. A date may be a year, a year and month, or a full date. Record a period nobody can account for as **Not known**. Where whole years are missing between two entries, the list names them, and it flags dates that overlap an earlier entry. Overlaps are allowed, because sources can disagree. Viewers see the history, but not the source or note of an entry that is not marked for publication.

The provenance text of the record is a separate field and stays as you wrote it. Nothing is read out of it. An entry is private unless you tick the box to include it in standard exports; changing such an entry withdraws the object's publication until it is reviewed again.

## 3. Collection Workflows

The software records the steps and evidence of collection work. It does not write your collections policy or procedural manual, check that staff follow them, or make an organisation compliant or accredited.

- **Arrivals and departures:** record deposits, enquiries, deliveries and releases with reference numbers, the other party, purpose, condition at handover and printable receipts.
- **Acquisition and accession:** acquisition proposals, two-person approval, proof of title and permanent accession numbers.
- **Locations and movements:** storage rooms, galleries, racks and outside venues. Every movement records origin, destination, authorising person, reason and time.
- **Physical checks:** scheduled or spot audits compare what is present with the recorded locations.
- **Catalogue:** object number, title, maker, classification, materials, dimensions, date, provenance, inscriptions, images and PDF documents.
- **Loans:** incoming and outgoing agreements, parties, periods, overlap protection, courier requirements, return dates and exact insurance values (`NUMERIC(18, 4)`).
- **Backlog and plans:** arrivals and long-stored items waiting for cataloguing, with record completeness indicators.
- **Condition and conservation:** graded condition reports, photographs and treatments in stages.
- **Valuations and insurance:** multi-currency valuations in 165 ISO 4217 currencies and units, policies and renewal reminders.
- **Rights and reproductions:** copyright and licence terms, publication clearance and reproduction requests.
- **Care and oversight:** bookings, collection reviews, incidents, emergency plans, disposal and an audit trail.

### Names and terms

**Names and terms** holds one record for each person, organisation, place and term, with other spellings. Places and terms can sit under a broader record.

- Link records to an object on its page, with a role such as maker, material or place made.
- **Match artist names** lists artist text that has no maker record. Choose or create the record, check the objects, then link. The text on the object is not changed.
- Two records may share a name if a detail, such as life dates, tells them apart. Nothing is matched or merged by name alone.
- **Merge a duplicate** moves links and names to the record you keep.
- The **Getty lookup** is off until an administrator turns it on. It sends the typed name to the Getty Research Institute and fills in a reference link you choose. Everything else works without the internet.

Registrars, curators and administrators can edit; other roles read.

### Parts, pairs and series

**Linked objects** on an object's page records how it belongs with others. Each link shows on both objects.

- **Has part** and **Part of** describe a whole and its parts, such as the panels of a polyptych. A part belongs to one whole.
- **Pair with** joins two objects. An object is in one pair at most.
- **Related object** covers anything else, such as a study for a painting. Add a note to say how they relate.
- For a **series**, create a record of kind **Series** under Names and terms, then link each object to it with the role Series. The series page lists its objects.

Links describe the objects only. Moving, lending or valuing one object does not change the others.

### Standard description

**Standard description** on an object's page holds other titles, the edition or state, height, width and depth in centimetres, and a fixed rights statement. The list holds the 14 Creative Commons and RightsStatements.org statements that Europeana accepts. The free-text rights fields stay as they are. Changing the statement ends any permission to publish the object until it is reviewed again. The application does not decide which statement applies to a work.

### Museum formats and harvesting

**Publishing** offers the published records as LIDO 1.1, Europeana Data Model (EDM), VRA Core 4 and CIDOC CRM files. They hold what the public catalogue shows, plus other titles, measurements, the edition, the rights statement and linked names other than "Associated name". They also hold the ownership history entries you marked for publication, without their notes. Internal descriptions, the provenance text, unmarked entries, values and unpublished objects never leave.

An administrator can turn on **harvesting**, which is off by default. It needs the public address of your collection and a contact email. Anyone can then read the published records over OAI-PMH at `/api/oai` (formats `oai_dc`, `lido` and `edm`) and fetch their approved pictures, without a key. Restoring a backup leaves harvesting off until an administrator turns it on again. EDM holds only objects with an approved picture and a rights statement. Publishing to Europeana goes through an aggregator; the application prepares Europeana-ready records and does not send them.

### Exhibitions

**Exhibitions** records each show with its organiser, summary, venues and dates, and object list. A touring show has one venue for each stop. A venue can point to one of your own locations.

- Add objects to the list, with their exhibition catalogue number and a note.
- Under each object, link its loans, movements and condition checks. Only records of that object are offered. Record a new one on the object's page first.
- The state (upcoming, on view, past) follows the venue dates. Mark a show as cancelled, or archive it. Archived shows are kept and cannot be changed until restored.
- Each object's page shows its exhibition history.

Listing an object does not move it, lend it or change its status. Registrars, curators and administrators can edit; other roles read.

### What's New

**What's New** in the menu lists the changes in the installed version and earlier ones, without internet. Under **System**, then **Updates**, an administrator can read what each newer version brings, including skipped versions, before asking for an update. The notes are written in English.

### Labels and scanning

**Scan** in the menu opens a record from its label. **Print labels** there, on the catalogue, on a record or on Locations makes labels for objects or storage places: A4 (21 per sheet), US Letter (30 per sheet) or a label printer (62 x 29 mm or 100 x 50 mm). Print at actual size with headers and footers off, and test on plain paper first.

A label carries a QR code, a Code 128 barcode, the number and a title, with the artist on larger labels. It carries no value, location or personal data. Numbers outside plain Latin characters get the QR code only. Borrowers' sites have no labels.

- The QR code and the barcode hold the number printed beside them, not a web address, so a label keeps its meaning with no network and after the server moves. To open the record, scan it from **Scan** inside the application. A phone's own camera app can at most show the number; some show nothing for plain text.
- The camera button needs a secure (https) address. On a plain local network, use a USB or Bluetooth hand scanner, or type the number.
- A hand scanner that types and presses Enter works in every scan box.
- The camera inside the application needs a secure (https) address, or the server's own computer.
- To move several objects, scan them under **Move scanned objects**, choose the destination and reason, then record.
- In **Location Audits**, scan each object to mark it sighted. Nothing is marked missing unless a person says so.

Locations cannot yet be renamed, merged or archived. If one was entered wrongly, register the correct location and record a movement for each object into it, so the history stays truthful.

---

## 4. Importing & Exporting Data

### Spreadsheet Import (CSV & XLSX)
Navigate to **Data Migrations / Import** to import existing spreadsheets:
- Supports `.csv` and `.xlsx` files with strict schema validation, calendar date validation, and ISO 4217 currency header inspection.
- CSV and XLSX column headings are English and stay the same in every language, so that other programs can read them. Use the printed reports for a translated copy.
- Automatically neutralizes spreadsheet formula injection (`=`, `+`, `-`, `@`) on exports.
- Preview validation findings row by row before committing any records to PostgreSQL.

### Reports & PDF Dossiers
Navigate to **Reports** to generate printable collection catalogues, loan/insurance summaries, valuation schedules, and CSV/XLSX data exports.

---

### Insurance policies and amounts

Under registers, a policy records its currency, type of cover, amount, deductible, territory, exclusions and a link to the signed document. **Renew** records a new period with later dates and keeps the previous one under *Earlier terms*. **Correct** fixes a typing mistake, asks for the reason and also keeps the earlier entry. A cancelled policy cannot be changed. Amounts keep the decimals of their currency (none for JPY, two for USD, three for KWD, four for CLF); anything finer is refused, not rounded.

## 5. Backups, Encryption & Disaster Recovery

Open **Backups & Updates** (Super Admin). **Overview** shows where backups go, what they hold, the latest runs and the setup steps. **Backups** holds the recovery key, schedule, encryption, off-site destination and access keys. **Restore** takes a chosen file or a backup from the list: choose, unlock, check, review, restore.

- **Off-site setup:** under **Backups**, enter the destination and save it, then enter the access keys below it. Keys are stored encrypted and never shown again. Give them no permission to delete.
- **What the statuses mean:** *Connection verified* means **Write and read a test file** passed: the retention rule was read and a small object written and read back. It does not show that a backup was copied. *A backup delivered off-site* means a whole archive was accepted and confirmed by the provider. Both count only for the current destination, retention period and keys: change any of them and they start again. A *file check* opens one archive and shows its date and ID. None of these is a restore rehearsal.
- **Damaged installation:** if the safety copy cannot be made, the Restore section offers to continue without it. It asks for your password.

- **Encrypted vs. Compressed-Only Archives:**
  - AES-256-GCM is required by default and uses the [backup recovery key](#backup-recovery-key). A manual passphrase of at least 12 characters overrides it for one snapshot.
  - Without a key, scheduled, pre-upgrade and pre-restore backups are blocked. To knowingly allow **unencrypted local backups** when no key is present, disable off-site sync, change Local backup protection and confirm your administrator password. Compression is not encryption.
  - [Configure provider-managed retention](OPERATOR-RECOVERY.md#remote-backup-retention) before enabling replication. A local success does not confirm a remote copy. Check each snapshot's replication state, attempt count and retry time. Keep local space available until the provider confirms the encrypted version.
- **Verification Before Restore:** Verification checks archive integrity only. It checks the release and manifest, dataset counts, row types, references, exact decimal values, currency codes, administrator identity and legacy credential encoding, and bundled file hashes. It does not test a password, prove archive provenance, or perform a trial restore. Rehearse recovery on a separate installation and check sign-in, records and files before relying on a backup. Keep the original archive if validation fails. Use its matching release in isolation to investigate incompatible data.
- **Restoring from a script:** every restore request carries a new UUID, as `operationId` in a JSON body or in the `X-Restore-Operation` header. Send the same value only to repeat the same request; it is then refused instead of replacing newer work. Requests without it, which earlier versions accepted, are refused (`RESTORE_REFERENCE_REQUIRED`). Uploaded backup files belong to you and to the present collection: after a restore, upload again.
- **Sign-in after recovery:** [Check the recovery policy](OPERATOR-RECOVERY.md#restore-identity-and-credentials) before confirming. Passwords are not imported. Verified local accounts keep their current access. On a new host, bootstrap its administrator first, create a [recovery key](#backup-recovery-key) there (a restore takes a safety copy before it replaces anything) and use that account to restore. Only the destination administrator keeps access and must change their password. Review and reset imported accounts before activation. All sessions and API keys are revoked. Keep host settings local unless you explicitly select the backup hour.
- **What a backup contains:** Every record, image and PDF of the collection, in one file. It contains no application code, no passwords and no server settings. Keep the [backup recovery key](#backup-recovery-key) separately: without it nobody can open the file.
- **Large collections:** Media stream to disk. The server needs free disk space for each backup, about the size of your images and PDFs. If there is too little, the backup is refused before anything changes. Records and the file index must fit in memory, see [large collections](SYSTEM-REQUIREMENTS.md#large-collections). People can keep working while a backup is made. The backup shows the collection at the moment when it started. During a restore the application is paused.
- **Connections that break:** A backup file is uploaded in parts of 16 MiB and continues after a short interruption. Keep the page open. A browser can continue an interrupted download. An idle upload becomes eligible for cleanup after 24 hours. Restart an unfinished transfer after upgrading from a version without committed offsets.
- **Older versions:** This version restores the backups of older versions. Older versions cannot read the new files.
- **Complete records:** each backup declares its manifest revision, and a restore requires everything that revision holds before it replaces anything. Revision 4, written now, always lists the parties, even when there are none. A backup from before parties were records restores without them; no party is made up from a name. One of revision 3 that holds parties must hold both their rows and their count. If both were removed from such a file, it cannot be told apart from an older one, so keep backup files where others cannot edit them. A revision newer than this version is refused.
- **Recommended Practice:** Store encrypted backups on separate physical media or off-site encrypted storage, and periodically test restoration on a separate staging host.

### Backup recovery key

The recovery key encrypts scheduled and manual backups, the off-site copy, the safety copy before a restore and the copy before an upgrade. First-run setup asks you to create it, download it and confirm it. You can do the same later, or replace it, under **Backups**. It is shown only once and takes effect at once, without a restart. Until a key exists, backups are blocked.

**Keep your own copy** in a password manager or a safe, away from this computer. Nobody can recover it for you and it is not inside any backup, so a replacement server needs your copy.

**Replacing it.** Existing backups keep the earlier key. Keep that key for as long as you keep them, and enter it when you verify or restore one of them.

**Managed by the server instead.** To keep the key in `.env`, set `MONDOIR_CM_SERVER_RECOVERY_KEY=1` when you run the installer for the first time:

```bash
MONDOIR_CM_SERVER_RECOVERY_KEY=1 ./install.sh
```

```powershell
$env:MONDOIR_CM_SERVER_RECOVERY_KEY='1'; ./install.ps1
```

The installer then writes `MONDOIR_CM_BACKUP_PASSPHRASE` to `.env`. A key in `.env` takes precedence, cannot be changed on the page, and is changed by editing the file and running `docker compose up -d`. Save a copy of it:

```bash
grep '^MONDOIR_CM_BACKUP_PASSPHRASE=' .env
```

```powershell
Select-String '^MONDOIR_CM_BACKUP_PASSPHRASE=' .env
```

An installation that already has this line, or `ATHAR_BACKUP_PASSPHRASE`, keeps using it. Older wizards wrote `BACKUP_ENCRYPTION_KEY`, which the application never read, so no backup depends on it.

**Recover on another computer.** Install there, create its administrator, then restore the archive under **Restore** and enter the key of the installation that made it. The new computer's own key does not open it. A wrong passphrase changes nothing.

---

## 6. Languages & Right-to-Left (RTL) Support

Mondoir Collection Manager ships with 8 built-in languages:
- **English (`en`)**, **Arabic (`ar`, full RTL)**, **Persian (`fa`, full RTL with Solar Hijri calendar)**, **French (`fr`)**, **German (`de`)**, **Spanish (`es`)**, **Italian (`it`)**, and **Dutch (`nl`)**.

Super Admins can customize institutional terminology under **Settings -> Translations** alongside the English reference.

---

## 7. Updating & Checking Dependencies

Mondoir Collection Manager is free to use under ELv2. No license key, activation, subscription or product registration is required. GitHub Releases in `mondoir/art-collection-management` are the only update source. A check for updates reads the public release list; it does not install anything.

1. Open **Backups & Updates** as Super Admin and click **Check for Updates**. The app queries GitHub Releases for new versions and audits your live Node.js, PostgreSQL, Alpine OS, and core npm package dependencies for outdated versions.
2. **Staging:** Unattended updates are disabled. [Stop legacy services](HOST-UPDATER.md) before using the new deployment. Production staging is unavailable until the updater can retrieve and verify all signed assets from the same GitHub Release. Do not obtain packages, signatures or keys separately. Checking for updates does not install a release.

---

## 8. Support, Licensing & Security

- **License:** Elastic License 2.0 (see [LICENSE](./LICENSE)). Free for internal non-commercial and commercial self-hosting; offering it to others as a hosted or managed service is not permitted.
- **Website:** https://collectionmanager.mondoir.com
- **Demo address (availability unconfirmed):** https://collectionmanager.mondoir.com/demo/
- **Security & Contact:** gm@mondoir.com (see [SECURITY.md](./SECURITY.md))

## Offline administrator recovery

One Super Admin is enough. Before replacing that account, create another active Super Admin, sign in separately and finish changing its temporary password. A suspended, locked, malformed or temporary account cannot take over. You cannot delete your own account or demote, suspend, remove or issue an administrative reset to the last available administrator.

Five failed sign-ins lock the account for 15 minutes. Wait for the full lockout to expire, then sign in normally if you know the password. Setup stays closed. If the password is lost, a trusted host operator can reset the existing active Super Admin without internet access. Use the installed, migrated image and local PostgreSQL in the installation directory. Do not run during maintenance or recovery. Stop the application, not PostgreSQL. Use a private Bash terminal without recording or tracing:

```bash
docker compose stop collection-manager
(
  set +x
  set -euo pipefail
  read -r -p 'Administrator email: ' address
  read -r -s -p 'New temporary password (12 to 200 characters): ' temporary
  printf '\n'
  printf '%s\n%s\n' "$address" "$temporary" |
    docker compose run --rm --no-deps -T collection-manager node /app/api/index.mjs reset-admin
)
docker compose start collection-manager
```

A refused reset leaves credentials unchanged. Check the email, password requirements and lockout expiry before trying again. A successful reset records an audit event and revokes the administrator's sessions. Sign in with the temporary password and immediately choose a different password. Do not put passwords in command arguments, logs or environment files. See [administrator security policy](SECURITY.md#administrator-continuity-and-recovery).

## Public display rights

Registrars and Super Admins can review any artwork, including one they entered. Only Super Admins can issue or revoke API keys. A copyright notice, possession of an object or rights for print, research or internal use do not grant publication rights.

1. Save the record privately. In **Publishing & API**, select the copyright statement and open **Review rights**.
2. Check the evidence authorises public display. Enter the rights holder (visible publicly), private reference to the agreement, inclusive start and expiry dates in UTC, and either catalogue text alone or catalogue text and the linked current image. Do not put sensitive details in the reference. Do not approve limited uses that exclude public display.
3. Confirm the scope and choose **Approve and publish**. Approval takes effect now, not on a future date. The server records your account and review time. Reload a stale review and check the latest record before confirming it again.
4. Use **Revoke** to withdraw approval. Expiry, replacement of the linked image and changes to the rights notice require fresh review. New public requests will not receive withdrawn content. Copies previously downloaded by external websites must be removed separately.

Migration 0023 unpublishes legacy records without deleting their notices. A catalogue restore does not transfer publication authority. Review the restored records before publishing again. Preserve evidence outside this application.

## Document access and review

Open **Documents** on an artwork. Choose a type before selecting a PDF. Selecting the file uploads and links it to that artwork immediately. Search matches only authorised filenames. A PDF opens in a separate tab. Use Next to continue after 50 results. Condition and valuation forms also attach PDFs to the selected work. Select the work first.

| Role | Upload and link | Read |
|---|---|---|
| Super Admin | All nine types, review legacy files | All known types, pending files, full system export |
| Registrar | All nine types | All classified types, no full system export |
| Curator | General | Linked general and condition |
| Conservator | Condition | Linked general and condition |
| Viewer | None | Linked general only |

General means non-confidential catalogue material. Never classify a legal or financial record as general. Use **title transfer** for acquisition and ownership evidence, **loan agreement** for loan documents, **insurance** for certificates, **valuation** for appraisals, **entry receipt** or **exit receipt** for custody evidence, and **deaccession** for disposal evidence. These seven classes, their links, financial amounts, owner and counterparty details, and legal evidence are restricted to Super Admins and Registrars. Only those roles can change acquisition or receipt records. A non-confidential procedure summary is not authority to open its documents.

After upgrading or restoring, a Super Admin must review earlier files. On the intended artwork open Documents, select **Review unclassified files from the entire vault**, inspect the file and choose its type. Confirm both the file and artwork before classifying. Leave uncertain records pending. The classification is audited. The application does not infer sensitivity from filenames or scan PDF contents. Links do not grant access. People who have already downloaded a copy retain it.

## Finding older records

The catalogue, loans, publishing and audit screens show pages from the server. Use the first, previous, next and last controls or change rows per page. A new filter starts at page one. Audit email and procedure filters match the full value. For partial matches, use the search box. Filtered audit CSV includes all matching pages, not just visible rows.

In procedure forms, open the object field, then search by object or accession number, previous number, artist or title. Select the matching row. In location audits, marking a page sighted only changes that page. Selections persist when switching pages within the same location. Check the tally before submitting.

Report downloads collect successive pages. If the count changes or the same ID appears twice, retry after concurrent changes finish. This is not a backup or a point-in-time snapshot.

## Image delivery limits

Request up to 200 records without images or 25 with `includeImages=base64`. Use `offset` for subsequent pages. The inline budget is 16 MiB decoded, including failed reads. `mediaBytesUsed` counts only delivered bytes. When `mediaTruncated` is true, inspect `omitted` for each artwork ID. For `budget`, request the individual image or use a smaller page. For `unavailable`, check storage and the original derivative before retrying. A missing approval does not grant access to an image.

Display derivatives are limited to 1600 pixels per edge and 5 MiB. Thumbnails are limited to 400 pixels per edge and 512 KiB. Four shared image operations may run at once, with at most two inline responses and one direct response per API key. On HTTP 429, wait before retrying. Keep original files separately when replacing invalid derivatives.

## Collection exports

In Reports, a Super Admin can download **Metadata only (JSON)** or **Portable archive with files (JSON)**. Save either download to private storage. Both contain confidential information, including financial and legal records. Neither is an encrypted backup or a restore input. Use Backups & Updates for recovery.

Both include organization settings, catalogue, locations, movements, entries and exits, loans, both object link tables, condition reports, valuations, acquisitions, location audits, incidents, documentation plans, checklist progress, insurance, emergency plans, treatments, reviews, uses, reproductions, migrations, authorized document and media metadata and audit summaries. They exclude accounts, credentials, system configuration, publication approvals and separate protected registers. Metadata has no file contents.

`GET /api/system/export` defaults to `mode=metadata` (`mondoir-metadata-v1`). With `mode=portable` (`mondoir-portable-v1`), `files` is a manifest containing the actual Base64 data, byte count and SHA-256 for each stored `display` and `thumb` derivative and `pdf` by asset ID. The application does not store original source photographs. Check the JSON parses, `complete` is true, counts and identifiers match, and decoded lengths and hashes agree. Discard interrupted downloads. If a download repeatedly fails, have an administrator check asset storage and file integrity before retrying.

## Dashboard dates and scope

The dashboard uses the UTC calendar date. Active objects exclude deleted, disposed, deaccessioned and returned records (including returns to owners and lenders). The physical inventory still includes an approved disposal pending handover. Permanent ownership is a legal classification. Loaned-in and loaned-out object counts reflect actual custody status. Return tracking counts active and overdue agreements, not requests, approvals or closed agreements. A return is overdue after its scheduled end date.

The offline catalogue uses SIX List One (17 September 2026). JPY and UYI display whole units, AED two decimals, KWD three, and CLF and UYW four. CSV retains the stored amount and code. Withdrawn currencies and previously accepted XDR and XSU are readable and restorable at stored precision, not selectable for new amounts. Use audited currency repair for a withdrawn organisation default. Never change a code as a substitute for conversion.

Current valuation means the latest effective valuation, not necessarily insurance. Currency totals are separate. A withdrawal clears the amount; zero remains a valuation. The most recent inspection determines due checks, including overdue checks and the next 60 days through day 60. A later inspection without a due date cancels that reminder. For same-day records the highest ID wins. Publication requires a current clearance through its inclusive expiry date. The catalogue completeness indicator requires description, dimensions and provenance.

## Server capacity and session expiry

All workers must use the same PostgreSQL database with session connections. Request limits are shared. A busy server may return HTTP 429. Wait before retrying. Only one online backup verification or restore can run at a time. Send the backup file itself, not an HTTP-compressed body. The binary request limit is 257 MiB including framing; expanded recovery data is limited to 256 MiB. Use host recovery for larger collections.

Sessions expire after seven days of inactivity (12 hours for Super Admins), with at most one sliding refresh per hour. Password changes invalidate prior sessions. Keep CSV exports private. Import untrusted text columns as text rather than formulas.

Use a direct HTTPS regional endpoint on port 443 for remote backups. Redirects, private addresses, custom ports and compressed responses are refused. Use a provider that returns its lifecycle response within 64 KiB. The local copy remains available if the provider is offline.
