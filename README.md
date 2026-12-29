<img src="artifacts/art-collection/public/apple-touch-icon.png" alt="Mondoir mark" width="72" height="72">

# Mondoir Collection Manager

Free, self-hosted art collection management software for museums, galleries, archives and private collectors.

[![Latest release](.github/badge-release.svg)](https://github.com/mondoir/art-collection-management/releases/latest) [![CI](https://github.com/mondoir/art-collection-management/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/mondoir/art-collection-management/actions/workflows/ci.yml?query=branch%3Amain) [![Licence: Elastic License 2.0](.github/badge-licence.svg)](LICENSE) [![Free to use under ELv2](.github/badge-free.svg)](LICENSE) [![No activation required](.github/badge-activation.svg)](#licence) [![Releases are signed](.github/badge-signing.svg)](RELEASE-SAFETY.md)

[![Self-hosted](.github/badge-self-hosted.svg)](ARCHITECTURE.md) [![Installs with Docker](.github/badge-docker.svg)](SYSTEM-REQUIREMENTS.md) [![Interface in 8 languages](.github/badge-languages.svg)](USER-GUIDE.md) [![Encrypted backups](.github/badge-backups.svg)](OPERATOR-RECOVERY.md)

![React](https://img.shields.io/badge/React-20232A?style=flat-square&logo=react) ![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white) ![Node.js](https://img.shields.io/badge/Node.js-339933?style=flat-square&logo=nodedotjs&logoColor=white) ![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?style=flat-square&logo=postgresql&logoColor=white) ![Go](https://img.shields.io/badge/Go-00ADD8?style=flat-square&logo=go&logoColor=white) ![Docker](https://img.shields.io/badge/Docker-2496ED?style=flat-square&logo=docker&logoColor=white)

[![Try the live demo](.github/demo-button.svg)](https://collectionmanager.mondoir.com/demo/) [![Installation guide](.github/install-button.svg)](#quick-start-docker-built-from-this-source)

[Try the live demo](https://collectionmanager.mondoir.com/demo/) · [Download the latest release](https://github.com/mondoir/art-collection-management/releases/latest) · [Installation guide](INSTALL-AND-REMOVE.md) · [Website](https://collectionmanager.mondoir.com/) · [Documentation](USER-GUIDE.md) · [System requirements](SYSTEM-REQUIREMENTS.md) · [Roadmap](ROADMAP.md) · [What's new](CHANGELOG.md)

The demo runs in your browser with sample data and may show an earlier version than this source. Use invented information only.

**Signed releases** are on the [Releases page](https://github.com/mondoir/art-collection-management/releases/latest); check them against the [release signing key](#release-signing-key). You can also build from source. See [requirements and measurements](SYSTEM-REQUIREMENTS.md) before you decide.

![Catalogue of invented artwork records with thumbnails, search and filters](docs/screenshots/catalogue.webp)

*The catalogue, with invented records and generated pictures.*

## Downloads

| Download | What it is |
| --- | --- |
| [`vX.Y.Z-release.tar.gz`](https://github.com/mondoir/art-collection-management/releases/latest) | The application source with its installers |
| Host tool: [Linux x86-64](https://github.com/mondoir/art-collection-management/releases/latest/download/mondoir-v7-linux-amd64), [Linux ARM64](https://github.com/mondoir/art-collection-management/releases/latest/download/mondoir-v7-linux-arm64), [macOS Intel](https://github.com/mondoir/art-collection-management/releases/latest/download/mondoir-v7-darwin-amd64), [macOS Apple silicon](https://github.com/mondoir/art-collection-management/releases/latest/download/mondoir-v7-darwin-arm64) | Checks signed releases; upgrades are supported on Linux only |
| [Checksums](https://github.com/mondoir/art-collection-management/releases/latest/download/SHA256SUMS) and [signature](https://github.com/mondoir/art-collection-management/releases/latest/download/SHA256SUMS.sig) | Digests of the release files, signed |
| [Component list](https://github.com/mondoir/art-collection-management/releases/latest/download/sbom.cdx.json) | CycloneDX SBOM |

[How to verify a first download](RELEASE-SAFETY.md#trusting-the-first-installation).

## What can my team do?

- Record entry, provenance, acquisitions, locations, loans, condition, conservation, rights and disposal.
- Compare valuations and insurance in their original currencies. Amounts retain four decimal places in storage. Reports use regional number formatting and currency-specific precision.
- Import spreadsheets, produce PDF dossiers and export records. Use encrypted backups for recovery, not spreadsheets.
- Assign Super Admin, Registrar, Curator, Conservator or Viewer access. Work in English, Arabic, Persian, French, German, Spanish, Italian or Dutch.

## Explore the application

| Artwork record | Loans |
| --- | --- |
| ![An artwork record with its picture, details and history tabs](docs/screenshots/artwork-detail.webp) | ![Outward loan agreements with dates and insured values](docs/screenshots/loans-custody.webp) |
| **Valuations and insurance** | **Reports and exports** |
| ![Valuation history with amounts, valuers and renewal dates](docs/screenshots/insurance-valuation.webp) | ![Official reports and export choices](docs/screenshots/reports.webp) |
| **Intake** | **Backups** |
| ![Intake of an arriving object with the receipt and condition steps](docs/screenshots/intake-inventory.webp) | ![Encrypted backups kept on the server](docs/screenshots/system-backups.webp) |

[More screenshots](docs/SCREENSHOTS.md): overview, users, small screens and right-to-left.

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
