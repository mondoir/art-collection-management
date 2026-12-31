<img src="artifacts/art-collection/public/apple-touch-icon.png" alt="Mondoir mark" width="72" height="72">

# Mondoir Collection Manager

A free, self-hosted collection management system for museums and cultural institutions, private and corporate collections, art foundations, galleries, family offices, independent collection managers and archives.

[![Latest release](.github/badge-release.svg)](https://github.com/mondoir/art-collection-management/releases/latest) [![CI](https://github.com/mondoir/art-collection-management/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/mondoir/art-collection-management/actions/workflows/ci.yml?query=branch%3Amain) [![Licence: Elastic License 2.0](.github/badge-licence.svg)](LICENSE) [![Free to use under ELv2](.github/badge-free.svg)](LICENSE) [![No activation required](.github/badge-activation.svg)](#licence) [![Releases are signed](.github/badge-signing.svg)](RELEASE-SAFETY.md)

[![Self-hosted](.github/badge-self-hosted.svg)](ARCHITECTURE.md) [![Installs with Docker](.github/badge-docker.svg)](SYSTEM-REQUIREMENTS.md) [![Interface in 8 languages](.github/badge-languages.svg)](USER-GUIDE.md) [![Encrypted backups](.github/badge-backups.svg)](OPERATOR-RECOVERY.md)

![React](https://img.shields.io/badge/React-20232A?style=flat-square&logo=react) ![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white) ![Node.js](https://img.shields.io/badge/Node.js-339933?style=flat-square&logo=nodedotjs&logoColor=white) ![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?style=flat-square&logo=postgresql&logoColor=white) ![Go](https://img.shields.io/badge/Go-00ADD8?style=flat-square&logo=go&logoColor=white) ![Docker](https://img.shields.io/badge/Docker-2496ED?style=flat-square&logo=docker&logoColor=white)

[![Try the live demo](.github/demo-button.svg)](https://collectionmanager.mondoir.com/demo/) [![Installation guide](.github/install-button.svg)](#quick-start-docker-built-from-this-source)

[Try the live demo](https://collectionmanager.mondoir.com/demo/) · [Download the latest release](https://github.com/mondoir/art-collection-management/releases/latest) · [Installation guide](INSTALL-AND-REMOVE.md) · [Website](https://collectionmanager.mondoir.com/) · [Comparison](https://collectionmanager.mondoir.com/compare) · [Documentation](USER-GUIDE.md) · [System requirements](SYSTEM-REQUIREMENTS.md) · [Roadmap](ROADMAP.md) · [Changelog](CHANGELOG.md)

The demo runs in your browser with a fictional collection and shows its version in the top bar. Email, backups, updates, network security, EDM files and OAI-PMH harvesting need your own installation. Use invented information only.

**Contents:** [Features](#features) · [Interoperability](#interoperability) · [Comparison](#how-it-compares) · [Costs](#costs) · [Screenshots](#explore-the-application) · [Install](#quick-start-docker-built-from-this-source)

**Signed releases** are on the [Releases page](https://github.com/mondoir/art-collection-management/releases/latest); check them against the [release signing key](#release-signing-key). You can also build from source. See [requirements and measurements](SYSTEM-REQUIREMENTS.md) before you decide.

![Catalogue of invented artwork records with thumbnails, search and filters](docs/screenshots/catalogue.webp)

*The catalogue, with invented records and generated pictures.*

<!-- release-notes:start -->
## What's new in 1.1.0

- Exhibitions, with venues, object lists and each object's exhibition history.
- One record for each person, organisation, place and term, linked to your objects.
- QR and barcode labels that work with no internet connection.
- Museum file formats: LIDO, Europeana Data Model, VRA Core and CIDOC CRM.

Released 2026-12-31. [Full changelog](CHANGELOG.md).
<!-- release-notes:end -->

## Downloads

| Download | What it is |
| --- | --- |
| [`vX.Y.Z-release.tar.gz`](https://github.com/mondoir/art-collection-management/releases/latest) | The application source with its installers |
| Host tool: [Linux x86-64](https://github.com/mondoir/art-collection-management/releases/latest/download/mondoir-v7-linux-amd64), [Linux ARM64](https://github.com/mondoir/art-collection-management/releases/latest/download/mondoir-v7-linux-arm64), [macOS Intel](https://github.com/mondoir/art-collection-management/releases/latest/download/mondoir-v7-darwin-amd64), [macOS Apple silicon](https://github.com/mondoir/art-collection-management/releases/latest/download/mondoir-v7-darwin-arm64) | Checks signed releases; upgrades are supported on Linux only |
| [Checksums](https://github.com/mondoir/art-collection-management/releases/latest/download/SHA256SUMS) and [signature](https://github.com/mondoir/art-collection-management/releases/latest/download/SHA256SUMS.sig) | Digests of the release files, signed |
| [Component list](https://github.com/mondoir/art-collection-management/releases/latest/download/sbom.cdx.json) | CycloneDX SBOM |

[How to verify a first download](RELEASE-SAFETY.md#trusting-the-first-installation).

## Features

### Collection management

| Capability | What it does |
| --- | --- |
| Artwork records | Titles and other titles, makers, dates, materials, edition or state, measurements in centimetres, images and documents. |
| Intake, acquisitions and accessioning | Entry checklists, a backlog for what has waited in storage, acquisition proposals and automatic YYYY.N or your own numbering. |
| Provenance and ownership | Provenance on each object, a permanent register and printable entry and exit receipts. |
| Locations and movements | Storage places by building, floor, room and unit, a history of every movement and location counts. |
| QR and barcode labels | QR and Code 128 labels for objects and places, on A4, US Letter and label printers. The codes hold the number only. |
| Camera and scanner use | Scan with a camera or a USB or Bluetooth scanner to open a record, move several objects or take a count. Camera scanning needs https. |
| Authority records and vocabularies | One record for each person, organisation, place and term, with other spellings. Optional Getty lookup, off by default. |
| Related objects and series | Parts, pairs, components and related works, shown from both sides, and series. |
| Exhibitions | Venues and dates, object lists, linked loans, movements and condition checks, and each object's exhibition history. |
| Loans in and out | Lenders and borrowers, multi-object agreements, second-person approval, overlap protection and returns. |
| Condition and conservation | Inspection reports and treatment records, with PDF documents kept beside the object. |
| Valuations and insurance | Appraisal history in each original currency, insurance policies, periods and renewals. |
| Rights and publication clearance | Rights statements, reproduction records and a review before anything is published. |
| Governance and disposal | Location audits, use bookings, emergency plans, collection reviews, deaccessioning and disposal. |

### Administration, security and infrastructure

| Capability | What it does |
| --- | --- |
| Staff accounts and roles | Super Admin, Registrar, Curator, Conservator and Viewer, enforced by the server. |
| Audit trail and history | Who changed what and when, with record histories. |
| Approvals | Second-person approval for loans and review steps for acquisitions and publication. |
| Session and network policy | Session limits, idle sign-out, session revocation and optional restriction to chosen networks. |
| Backup and restore | Encrypted backups, integrity checks and restore. Optional copies to S3-compatible storage you choose. |
| Settings in the application | Organisation, users, email, storage keys and translations without editing server files. |
| Signed releases | Releases are signed. The operator approves each upgrade, after a verified backup, with rollback. The host updater runs on Linux. |
| Self-hosted, no cloud required | No mandatory cloud service, account or activation. |
| Eight interface languages | English, Arabic, Persian, French, German, Dutch, Italian and Spanish, with right-to-left layouts. |
| No licence fees | No subscription or per-user fee under the Elastic License 2.0. You pay your own hosting and support. |

## Interoperability

Bring records in and take them out again. The museum formats cover published objects and a documented set of fields; none is certified.

| Capability | What it does |
| --- | --- |
| Spreadsheets | CSV and XLSX import with checks before anything is written, and CSV export with formula protection. |
| Reports | Six CSV and printable ledgers. Reports and receipts print to PDF from your browser. |
| Portable collection export | A JSON archive of the collection, separate from the encrypted backup used for recovery. |
| LIDO 1.1, VRA Core 4 and CIDOC CRM | Downloads of published records. CIDOC CRM is an RDF mapping of selected fields. |
| Europeana Data Model | EDM files for objects with an approved public image and a standard rights statement, on your own installation. Nothing is sent to Europeana: delivery goes through an aggregator. |
| OAI-PMH harvesting | Aggregators can collect published records once an administrator turns it on. It needs a server they can reach. |
| Publishing API | A keyed API serves published records as JSON, JSON-LD and Dublin Core, without valuations or storage locations. |
| Standard rights statements | RightsStatements.org and Creative Commons identifiers on each object. |

The museum formats hold published records and a documented set of fields. The software is not certified and does not claim full compliance with any standard. It does not publish to Europeana: EDM files reach Europeana only through an aggregator that accepts them. See the [user guide](USER-GUIDE.md).

## How it compares

A summary from vendor pages read on 31 December 2026. The [full comparison](https://collectionmanager.mondoir.com/compare) covers seventeen topics, separately licensed features and what is not publicly documented, with every source.

| Product | Cost as published | Hosting |
| --- | --- | --- |
| Mondoir Collection Manager | Free under ELv2; you pay hosting | Your own server |
| TMS Collections | No price published | Managed or your own servers |
| Axiell Collections | No price published | Cloud or on premises |
| MuseumPlus | No price published | SaaS or your own servers |
| Artlogic | From £156 a month | Cloud |
| Artwork Archive (museum plans) | $46 to $186 a month, less paid yearly | Cloud |
| Collector Systems | $95 or $185 per user per month | Cloud |
| CatalogIt | Free up to 50 entries; organisations from $540 a year | Cloud |
| PastPerfect | Desktop from $696 once; web plans yearly | Desktop or cloud |
| CollectionSpace | No licence fee (ECL 2.0) | Your own or hosted by Lyrasis |
| CollectiveAccess | No licence fee (GPL v3) | Your own server |

Another product may suit you better if you want a supplier to host the system, a contracted support organisation, a ready-made public website, IIIF, gallery sales tools or a phone app with offline capture.

## Costs

- **Software:** no licence fee, subscription, per-user fee or activation under the [Elastic License 2.0](LICENSE).
- **Infrastructure:** you pay for your server, storage, backups and any domain or mail service. The smallest tested server has 2 vCPU, 4 GB of memory and 40 GB of disk.
- **People:** installing, updating and backing up need someone who can look after a server. No paid support service is included.

## Explore the application

| Artwork record | Loans |
| --- | --- |
| ![An artwork record with its picture, details and history tabs](docs/screenshots/artwork-detail.webp) | ![Outward loan agreements with dates and insured values](docs/screenshots/loans-custody.webp) |
| **Valuations and insurance** | **Reports and exports** |
| ![Valuation history with amounts, valuers and renewal dates](docs/screenshots/insurance-valuation.webp) | ![Official reports and export choices](docs/screenshots/reports.webp) |
| **Exhibitions** | **Names and terms** |
| ![An exhibition with its venue, dates and object list](docs/screenshots/exhibition.webp) | ![One record for a person, with another spelling and linked objects](docs/screenshots/authority-record.webp) |
| **Intake** | **Backups** |
| ![Intake of an arriving object with the receipt and condition steps](docs/screenshots/intake-inventory.webp) | ![Encrypted backups kept on the server](docs/screenshots/system-backups.webp) |

[More screenshots](docs/SCREENSHOTS.md): overview, labels, users, small screens and right-to-left.

## Quick Start (Docker, Built From This Source)

For a **new, isolated installation** only. Existing operators should preserve their project name, volumes, settings and backups. Do not clone over a running installation or switch its update URL.

1. Check [system requirements](SYSTEM-REQUIREMENTS.md). The smallest measured Ubuntu 24.04 x86-64 host had 2 vCPU, 4 GB RAM and 40 GB disk. Prefer 4 vCPU, 8 GB and 80 GB SSD. Allow 2 or 4 GiB respectively for the app and extra disk for files and backups. Start Docker with the Compose plugin and check `docker compose version`.
2. With repository access, obtain the full commit ID of a revision you have reviewed through a trusted channel. Use Git in Bash or PowerShell:

   ```text
   git clone --no-checkout https://github.com/mondoir/art-collection-management.git
   cd art-collection-management
   git checkout --detach FULL_REVIEWED_COMMIT_ID
   git rev-parse HEAD
   git status --porcelain
   ```

   Replace `FULL_REVIEWED_COMMIT_ID` with that 40-character ID. Stop on errors, a different ID or any status output. This identifies the source, not the signer. A build needs network access to fetch images and packages.
3. Run the installer from that folder as a user with Docker access. Docker access grants extensive control over the host.

   | Platform | Command | Test coverage |
   | --- | --- | --- |
   | Linux | `bash ./install.sh` | Real containers on Ubuntu 24.04 x86-64 |
   | macOS | `bash ./install.sh` | Installer and wizard with simulated Docker only |
   | Windows | `powershell.exe -NoProfile -File .\install.ps1` | Installer and wizard with simulated Docker only |

   On desktops start Docker Desktop in Linux container mode. If PowerShell policy blocks the script, consult your administrator. The [graphical installer](USER-GUIDE.md#with-the-graphical-wizard) requires Node.js 20 or later.
4. Check `docker compose ps`. Open the printed loopback address, usually `http://127.0.0.1:8080`. Use the one-time token privately to create the first Super Admin. Confirm the organisation, language and currency before adding records. Configure HTTPS before remote access.
5. Protect `.env` and store the [backup recovery key](USER-GUIDE.md#backup-recovery-key) separately from the host. Create an encrypted backup and practise restoring it on a disposable host. If setup fails, preserve volumes and `.env`; never post logs containing the setup token.

## System requirements

Smallest tested server: 2 vCPU x86-64, 4 GB memory, 40 GB disk, Ubuntu 24.04. Recommended: 4 vCPU, 8 GB, 80 GB SSD. [Details and measurements](SYSTEM-REQUIREMENTS.md).

## Who controls the data?

You run the database, document storage and backups. Collection work continues offline without activation or a Mondoir account. You control who can sign in, what may be published, where copies are stored and when to remove them. Review rights before sharing images or exports. GitHub discovery and optional off-site copies involve external services. See [what leaves your server](DATA-FLOWS.md) and [architecture and privacy](ARCHITECTURE.md).

## Operations and support

Ask setup questions or suggest improvements in [Discussions](https://github.com/mondoir/art-collection-management/discussions). Report reproducible, non-sensitive bugs in [Issues](https://github.com/mondoir/art-collection-management/issues). The [Releases](https://github.com/mondoir/art-collection-management/releases) page lists published packages when available. Use GitHub’s **Star**, **Watch** and **Fork** controls on the [repository page](https://github.com/mondoir/art-collection-management) where your permissions allow them.

- [Maintainer guide](GOVERNANCE.md) · [Notice](NOTICE) · [Third-party notices](THIRD_PARTY_NOTICES.md)
- [Install, stop, update and remove](INSTALL-AND-REMOVE.md) · [Operator recovery](OPERATOR-RECOVERY.md) · [Administrator recovery](USER-GUIDE.md#offline-administrator-recovery) · [Troubleshooting](TROUBLESHOOTING.md)
- [Linux host updater](HOST-UPDATER.md) · [Release controls](RELEASE-SAFETY.md). Discovery is not installation. Do not enable unattended upgrades. A source build lacks an approved signing key.
- [Supported versions and private security reporting](SECURITY.md). Report suspected vulnerabilities privately to [gm@mondoir.com](mailto:gm@mondoir.com). For general help, send the revision, OS, Docker version and redacted symptoms only.
- [Development](DEVELOPMENT.md) · [Contributing](CONTRIBUTING.md) · [Contributor agreement](CLA.md) · [Code of conduct](CODE_OF_CONDUCT.md)

[Optional sponsorship](SPONSORS.md) does not affect access to the software.

## Take part

Suggest and ask in [Discussions](https://github.com/mondoir/art-collection-management/discussions), report bugs and ask for features in [Issues](https://github.com/mondoir/art-collection-management/issues), and send changes as [pull requests](https://github.com/mondoir/art-collection-management/pulls). See [contributing](CONTRIBUTING.md). Translations and right-to-left checks are welcome. Report vulnerabilities [privately](SECURITY.md), never in an issue. **Star** bookmarks the project, **Watch** tells you about changes and **Fork** makes your own copy.

[![Pull requests welcome](.github/badge-prs.svg)](CONTRIBUTING.md) [![Translations welcome](.github/badge-translations.svg)](CONTRIBUTING.md)

[![Stars](https://img.shields.io/github/stars/mondoir/art-collection-management?style=flat-square&logo=github)](https://github.com/mondoir/art-collection-management/stargazers) [![Forks](https://img.shields.io/github/forks/mondoir/art-collection-management?style=flat-square&logo=github)](https://github.com/mondoir/art-collection-management/forks) [![Contributors](https://img.shields.io/github/contributors/mondoir/art-collection-management?style=flat-square)](https://github.com/mondoir/art-collection-management/graphs/contributors) [![Last commit](https://img.shields.io/github/last-commit/mondoir/art-collection-management/main?style=flat-square)](https://github.com/mondoir/art-collection-management/commits/main) [![Commit activity](https://img.shields.io/github/commit-activity/m/mondoir/art-collection-management?style=flat-square)](https://github.com/mondoir/art-collection-management/commits/main)

## Release signing key

Releases are signed with this Ed25519 key. It is also published on the [project website](https://collectionmanager.mondoir.com/#signing-key); compare both before you trust a download. See [how to verify](RELEASE-SAFETY.md#trusting-the-first-installation).

| | |
| --- | --- |
| Public key | `17a281e928f9e8587ca4b26d736c1b64b2dbe989ae671cf07616804a3c73461f` |
| SHA-256 fingerprint | `268d206fe10bddbc81e14f9db1cd91a207876d1d4b14cb9d55c9430554147520` |

## Licence

[Elastic License 2.0](LICENSE) permits free internal use, including commercial use. This is source-available software. You may not offer a hosted or managed service that gives third parties access to a substantial set of features. Preserve the notices and respect the licence's restrictions on protected functionality. Keep the licence with redistributed copies and identify modifications.
