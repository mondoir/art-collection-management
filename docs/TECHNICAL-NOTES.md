# Technical notes for maintainers

Implementation and migration details. Notes for users are in [CHANGELOG.md](../CHANGELOG.md).

## 1.2.0

- Database migration 0062 adds `provenance_entries`. No stored data is rewritten.
- Backups declare manifest revision 6. Earlier releases refuse them; this release restores revision 5 and older.
- Provenance: `GET`, `POST /api/artworks/{id}/provenance`, `PATCH` and `DELETE /{entryId}`, `POST /{entryId}/move`. Only entries with `isPublic` reach standard exports, and `note` never does.
- `PATCH /api/artworks/{id}` answers 409 `CONTROLLED_FIELD` when a value set by another procedure differs from the stored one.
- `GET /api/artworks/classifications` lists the values in use. The offered words are in `lib/catalogue-vocabulary.mjs`.
- New works have no public slug until publication is approved. Existing slugs and numeric addresses keep working.
- `MONDOIR_CM_BIND_ADDRESS` sets the listening address. Unset keeps all interfaces.
- `amountAed` and `totalValuationAed` are legacy names; the amount is in the currency given with it.

## 1.1.1

- Interface only: no database migration, API or backup format change.
- Sidebar sections are defined in `artifacts/art-collection/src/lib/nav.ts`. Open sections are stored in the browser under `nav-open-groups`.

## 1.1.0

- Database migrations 0057 to 0061 add tables and columns only. Earlier data is unchanged.
- The build tool dependency js-yaml is at 4.3.3 (GHSA-2xrw-5p2q-h55j). It is not part of the running application.
- Backups declare manifest revision 5. Earlier releases refuse them; this release restores revision 4 and older.
- New routes: `/api/oai`, `/api/oai/image/{registerId}` and `/api/oai/record/{registerId}` answer without sign-in, only while harvesting is on. A restore always leaves harvesting off.
- `GET /system/updates/notes` reads `lib/release-notes.json` at the offered tag, for display only. Signature and staging checks are unchanged.
- The GitHub release text is written from `lib/release-notes.json`; `node scripts/release-notes.mjs check` runs in CI and before signing.

## 1.0.81 - 30 December 2026

- The overview and the Valuations page no longer add up the value of the collection. Each object keeps its value and history, and the reports are unchanged.
- Registers name a temporarily held or borrowed object by its receipt or loan number instead of leaving the number empty.
- Loan buttons say what they do: Approve, Start loan, Record return.
- Dates read the same on every register.
- Borrower locations show their name without a generated code, and locations without climate targets no longer show empty readings.
- Entry and Exit now comes before the Accession Register in the menu, in procedure order.
- Entry and exit receipts no longer repeat the object's title underneath itself.
- Acquisition method, use type and incident type are shown translated.

## 1.0.80 - 29 December 2026

- 29 December 2026: the dashboard panel is now "Record completeness", and the guide describes the collection workflows in plain terms without reference to an external standard.
- 29 December 2026: the dirham sign is drawn for this project, and the website fonts are served from the website itself.
- 29 December 2026: releases are signed by a restricted signing service after approval. The public key and fingerprint are published.
- 29 December 2026: this repository holds the application, installers, release workflow and user documentation. Test suites stay with the maintainers.
- The update check now has three results: update available, no update, or unknown. It confirms the identity of the official repository, requires a complete release, and keeps what was last verified when a check fails.
- Checking for updates when nothing has been published now says that no update is available, instead of reporting a failure. Update messages name Mondoir Collection Manager, not a repository path.
- Confirming, unlinking or linking a receipt now applies only to the loan and records you reviewed. If they changed meanwhile, nothing happens and you are asked to look again.
- The session and network policy forms no longer discard what is typed while a saved change reloads.
- Checking a backup now refuses a receipt that records how its party was assigned but names none, as restoring would.
- The sign-in screen and footer no longer show a company address, and detecting a region uses the time zone only.
- Opening the sign-in screen no longer logs an error in the browser.
- New installations create the backup recovery key in the application, at the end of first-run setup, and can replace it without a restart. A server-managed key is chosen with `MONDOIR_CM_SERVER_RECOVERY_KEY=1`. Existing installations are unchanged.
- A loan's party or site can be changed on screen before dispatch. Two people can no longer create identical parties at the same moment or overwrite each other's change.
- Renaming a party no longer makes its receipts look like another party's. The receipt and the loan show which arrivals need a decision, and an arrival unlinked by mistake can be linked to its loan again without recording a movement.
- Backups declare manifest revision 4. A current backup without its parties is refused before anything is replaced; older backups restore as before.
- Older receipts keep the identity they were recorded with. Identifying a loan no longer gives its party to linked receipts, a return closes only an arrival proven to be the loan's, and a registrar confirms any other receipt one at a time. The site of a dispatched or closed loan can no longer be replaced, and changing it on an approved loan needs approval again.
- First-run setup: it no longer warns about unsaved changes before anything has been typed.
- Imports: while the last import has no known result, the Import button is off and the reason is shown beside it. Before, confirming did nothing and said nothing.
- Password reset: asking for a link from the sign-in screen now sends it. The form was placed inside the sign-in form.
- Backups: a destination test or a file check no longer makes your own open settings form report that someone else saved.
- Sign-in screen: it no longer asks for settings before anyone is signed in.
- Money: changing the currency of a loan or a work now needs the amount in that currency, clearing it, or confirming the same figure. A restore refuses unknown currency codes in insurance history.
- Lenders and borrowers are records of their own, so two of the same name stay separate. After updating, a registrar identifies the party of each loan that is not yet active before activating it. A legacy receipt marked open now closes with its loan, and a wrongly linked one can be unlinked.
- Loans out: every borrower has a location of its own. Works recorded at another borrower because the names began alike are moved to theirs, with a new movement and an audit entry.
- Screens: on an installation in another language, text typed before the language arrived is no longer lost. The currency link no longer appears empty.
- Screens: text typed on the sign-in or first-setup screen is no longer cleared a moment after it opens; contrast of small labels and accent text now meets WCAG AA.
- Restore: every destructive request must carry its own reference (scripts written for earlier versions need one line added), and uploaded files are tied to one person and one collection.
- Shared workstations: an open page can no longer write under a sign-in that replaced its own, and it clears what it showed.
- Off-site: a copy or retention decision can no longer mix the keys of one server process with the settings recorded by another, and local files are retired only under a destination that cannot change during the decision.
- Loans in: only a chosen receipt for a loan from the same lender becomes its arrival; returning a loan no longer closes a receipt recorded for something else.
- Insurance: the ordinary edit can no longer move a period before the one it replaced; a currency change no longer keeps amounts silently; damaged period history is refused on restore and never written over.
- Added a troubleshooting page.
- An insurance record can be corrected with a reason for any period, including ended periods and ended policies, and the insurer, policy number and insured party can be corrected too. The earlier values stay on the record.
- A blank passphrase now uses the server's recovery key when checking or restoring a backup, as the screen said.
- Closing a dialog returns the keyboard focus to where it was.
- Form examples no longer assume a particular place or a two-decimal currency.
- Intake no longer shows a different arrival from the one asked for, keeps the right total on a page beyond the end, and judges an ended arrival by what was recorded during it rather than by where the object is today.
- A restore whose outcome is not known is no longer headed "Restore failed".
- Backup downloads no longer print a listener warning. It was not a leak.
- A restore now has a recorded outcome. A lost connection no longer looks like a failure: after signing in again the administrator is told whether the collection was replaced, the same request cannot replace it twice, and other restores are blocked in the browser until the answer is known (W04).
- Off-site proof now belongs to the exact credentials in use: a changed server secret, unreadable saved keys or missing keys no longer leave a destination shown as tested or current, the last confirmed copy is shown separately as history, and an unfinished large copy is restarted, not continued, after the keys change (W03). Installations using server keys need one new off-site test after upgrading.
- Arrival evidence can only name an entry receipt that lists the object, one object cannot be on two open arrivals by any path, an incoming loan takes over the arrival already recorded for its works, and restores keep every link exactly. Records whose arrival cannot be told are listed on the intake page for a registrar (W02).
- Restoring a backup now ends earlier import references: they answer that the collection was replaced, never with another batch, and nothing sent before the restore is imported afterwards. Pages left open reload before they can change the restored records (W01).
- System requirements measured again for the source of version 1.0.80, on both server sizes and with restores up to 900 MiB of files (V07).
- Server messages, printed report headings, country and currency names and new help topics for backups, email and arrivals are shown in the seven built-in languages. Translations have not yet been reviewed by native speakers. The English licence and legal text remains authoritative, and CSV files keep their English headings. Spreadsheet templates use neutral example data, and an empty storage region now means us-east-1 (V06).
- Intake evidence is now tied to the entry receipt it was recorded for. An object cannot be on two open entry receipts (409 `RECEIPT_OVERLAP`), a placement no longer counts once the object is back in transit, and every member of a large receipt can be reached (V05).
- API change: `POST /location-audits` requires both `foundArtworkIds` and `missingArtworkIds`, as lists of distinct objects, empty where there are none. Earlier, an omitted missing list counted every unmarked object as missing (V05).
- Artwork spreadsheet imports, treatment costs and the first policy entered at setup now refuse amounts finer than the currency allows. Stored amounts are unchanged (V05).
- Insurance: a renewal that starts later no longer presents itself as today's cover; the period in force is shown with its own amount. Starting a period before the current one ends needs a reason (V05).
- The server keeps what became of every import. A lost reply is settled with a definite answer (an import not yet written is stopped and can no longer run), only its author is told, and a reference cannot be reused for different settings (V04). API: `operationId` is now required on `/migrations/commit`.
- Email settings and the link address are saved together or not at all. The address is accepted only from an administrator who is using the application at it (or from `MONDOIR_CM_PUBLIC_URL`), changing it cancels unused reset links, and turning email off keeps the settings and password (V03). API: use `PUT /system/integrations/mail`.
- An off-site test or copy now counts only for the exact destination and keys it used. Changing them, switching off and on, or changing back requires a new proof, an old test can no longer overwrite a newer one, and a local backup is not removed on the strength of an outdated copy. After upgrading, test the destination again (V02).
- Replacing the credential encryption key is safe with several processes: keys are never overwritten, a replaced key is kept while anything may need it, and an unreadable secret stops the change before anything moves (V01).
- Acceptance drills follow the current rules for currency precision and loan edit versions.
- Screen text that was only in English (forms, registers, settings, system pages, messages) is now translated into Arabic, Persian, French, German, Dutch, Italian and Spanish. Translations are machine-made and await native-speaker review. The guidebook, legal terms, server messages, export column headings and country and currency names remain in English (N07).
- Drafts belong to the signed-in person and are removed at sign-out; a location count is refused if the objects there changed; a lost import answer is looked up instead of reported as a failure, and repeating it cannot import twice; leaving unsaved work asks first, including with the back button (N06).
- Money: amounts finer than their currency allows are refused, never rounded. Insurance policies show currency, type, deductible, territory, exclusions and evidence; renewals and corrections keep earlier terms; editing from an out-of-date view is refused (N05). API clients must send `revision` to change a policy and `expectedUpdatedAt` to change loan terms.
- Intake: progress is counted per arrival; unfinished items list what is missing, are searchable and paged; all objects of a receipt are shown; deleted objects are no longer readable through intake (N04).
- Backup recovery key and storage access keys can be set up in the application. Off-site status now applies only to the current destination and keys; run a test and a backup after upgrading.
- Email can be set up and tested on a new Email page and applies without a restart.
- Email and off-site storage credentials can be saved in the application, encrypted. Server variables keep working.
- Optionally restrict sign-in to private or listed networks.
- The setup links now stop at their section, the off-site fields are visible before the switch is on, and an update check with no published release says so.
- Search boxes and filters now have names that screen readers announce.
- Setup no longer invents rooms or drops half-filled details. Help matches the screens and covers backup, restore and staff. Sign-out on the forced password change.
- Settings and import warn before unsaved work is lost. Import says what it will add and confirms first. Staff can choose their own display language.
- Fixed: API keys issued from the Publishing page were refused by the public API.
- Reports show only what your role may read. Publishing warns before a change withdraws an object, and API keys stay hidden. The audit log filters by date.
- Governance and register actions explain what they do and ask for their evidence. A location count never calls unreviewed objects missing. Fixed: starting a booking now checks the object is actually here.
- Location cards open their objects. Loan arrivals and returns need a chosen destination, overdue dates use your time zone, and an edit from an out-of-date copy is refused.
- Every figure on the overview opens the records it counts, including overdue loans and missing information. Artwork pages show photograph thumbnails.
- Menus and actions follow your role. Forms warn before discarding what you typed, lists keep your place, and an unreachable server is reported as such.
- Intake marks a step done only when its record exists, resumes per object and keeps the receipt's object through accession.
- Backups & Updates is split into sections, with real setup steps, run results, an off-site write and read test, restore from the list and translated text.
- Added a roadmap and a sponsorship policy.
- Security scans block unfixed High and Critical findings; the image carries third-party licence texts.
- Signed releases now lapse after a year, and an update listed by the application is marked as not yet verified.
- The host updater keeps your memory limits. Run `adopt-settings` once before upgrading; settings it cannot keep now stop the upgrade.
- Two people editing the same record can no longer overwrite each other. API updates to artworks and settings now need the `revision` you read.
- Object histories and the account list load a page at a time.
- Impossible dates such as 30 February are refused. Existing ones are listed on the system page, not changed.
- "Today" follows your organisation's time zone.
- New installations assume no country, time zone, currency or tax. Existing settings are unchanged.
- Optional email: password reset links and chosen alerts, over encrypted connections only.
- See who is recently active, review and end sign-in sessions, and set session limits and expiry. Sessions now also end after 30 days.
- Changing, suspending, resetting or removing an account now asks for your password. Passwords set by an administrator must be replaced at first sign-in. Sign-in and sign-out stay consistent with the audit trail when storage fails.

- Updated dependencies, pnpm and GitHub Actions, and removed unused libraries.

This distribution continues Mondoir Collection Manager under the Elastic License 2.0. It starts from a reviewed snapshot of the self-hosted edition, with the existing copyright notices, contributor terms and database migration history. Releases through 1.0.78 belong to the previous repository. The source includes later corrections and is not the published 1.0.78 package.

- Repaired stored release addresses and cleared obsolete release details without changing the installation identity or backup schedule.
- Added a manual bootstrap rehearsal with owner fingerprint verification and a drained backup path for pre-maintenance installations.
- Update discovery, signing and host verification name this repository only, from one shared definition. The source version is 1.0.80. Data, volume and service names are unchanged.
- Documented the contact for optional sponsorship enquiries.
- Added structured issue forms, private reporting links, code ownership and review checks.
- Linked repository checks, help and release history without third-party status services.
- Added source verification, deployment boundaries and signed release status.
- Documented dependency notices, maintainer checks and precautions for existing installations.
- Financial entry, display and reporting share a currency catalogue. Stored amounts and machine-readable exports retain their original precision.
- Restore checks account for the memory used by the file index. Upload workers coordinate offsets and verify the sealed file.
- Readiness reflects the end of maintenance without waiting for a cached result to expire.
- Upgrade tests use fixed historical inputs, without requiring previous repository access.

See [release controls](RELEASE-SAFETY.md) before installing or updating. Historical archives are test inputs, not recommended downloads.
