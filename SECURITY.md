# Security Policy

## Supported Versions

Report issues against the current `main` source and identify the exact revision. After the first signed release, security fixes are provided for the latest release; upgrade to receive them. Advisories are published on GitHub with the fixed version, after a fix is available. This repository has no supported signed release yet. Earlier packages through 1.0.78 have no guaranteed backports. Reports about them are welcome.

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Email us privately at **gm@mondoir.com** with:
- A clear description of the vulnerability and its potential impact
- Steps to reproduce or a minimal proof of concept
- Affected version and deployment environment

Use synthetic examples. Never send live credentials, collection exports or personal records. We aim to acknowledge reports within 48 hours, not to resolve them in that time. If you have no reply after five business days, follow up privately in the same thread. Coordinate validation and disclosure privately with the maintainer.

## Administrator continuity and recovery

A single active administrator is supported. Failed sign-ins trigger a 15-minute lockout at five failures. Neither lockout nor mandatory password rotation opens bootstrap. An installation-local marker records completed setup independently of collection backups. Upgrades with existing accounts start closed. Never erase accounts or edit the marker to recover access.

Account changes, credential state changes and destination recovery serialize with administrator checks. You cannot remove, suspend, demote or administratively reset the last ready Super Admin. A replacement must already be active, unlocked, have a usable sign-in address and correctly encoded credential, and have completed password rotation. Password format does not prove possession. Verify a replacement by signing in independently. The account deletion route also refuses self-deletion.

Only the trusted host operator may use [offline administrator recovery](USER-GUIDE.md#offline-administrator-recovery). This does not create, promote, unlock early or reactivate an account. It revokes sessions and requires password replacement before collection access. Protect database and Docker access as administrator access. Never send credentials in a support request. If no active administrator exists, preserve the database and investigate the installation history with the authorised owner.
