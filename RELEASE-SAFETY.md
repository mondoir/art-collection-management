# Release controls

The installed collection is free under ELv2 and works offline. A failed network check never disables local functions. Updates require network access only for discovery and download, plus any missing build dependencies. There is no registration, activation or entitlement server.

## Two ways to install

- **From reviewed source with repository access.** Clone the repository and [run an installer](README.md#quick-start-docker-built-from-this-source). You trust the commit that you built. The result has no trust anchor and cannot authorize a release.
- **From a signed release.** Download it from the [Releases page](https://github.com/mondoir/art-collection-management/releases). The verifier comes with an installation that is already trusted and checks the package against a key outside it; for a first installation, follow [Trusting the first installation](#trusting-the-first-installation). Installing and upgrading from a published release on a real server has not been independently checked.

## Maintainer controls

The signing key is one Ed25519 key held as an encrypted secret of a signing service on Cloudflare. It is not stored in GitHub or in any repository, and the service has no route that returns it. Its public half is compiled into the host tool and set as the repository variable `RELEASE_PUBLIC_KEY`.

The service signs only when all of these hold, proved by GitHub's short-lived OpenID Connect token: the official repository (by name and ID), its protected `main` branch, the release workflow file on that branch, a manual start, the `release` environment (which requires approval) and release information that names the very commit that is running. Whoever controls the Cloudflare account, or can change `main` and approve the environment, can produce a signed release: protect both accounts with two-factor authentication.

The workflow **Signed GitHub release** takes a tag on the current `main` commit. It requires passed CI and a new version, builds the source archive, SBOM and four host executables with the public key embedded, obtains the signatures, verifies them against `RELEASE_PUBLIC_KEY`, uploads a draft, compares what it holds with what was verified and publishes it. Never repair a published release by replacing assets. If a run fails and leaves a draft, inspect and delete the draft before retrying.

### Publishing a release

1. Raise `VERSION` above every existing tag in a reviewed pull request and wait for the checks on `main`. Versions 1.0.71 to 1.0.79 are not used here.
2. Keep immutable releases, the rules for `main` and `v*` tags, and the approval requirement of the `release` environment switched on.
3. Tag exactly that commit, start **Signed GitHub release** with the tag and approve it.

After publication the workflow reads the release's `immutable` flag. If it is false or unreadable, stop promotion and upgrades, preserve the files and logs and check the release independently. Do not rerun, delete or replace assets.

The private key cannot be copied out of the service. If it is deleted or may be compromised, make a new key, publish its fingerprint and have operators install a new host tool by the manual route below.

## What a release consists of

| File | What it is | Protected by |
| --- | --- | --- |
| `vX.Y.Z-release.tar.gz` | The source archive the host tool installs, including the installers | Digest in the signed manifest and in the signed checksum list |
| `release.json`, `release.sig` | Protocol, repository, version, tag, commit, archive digest, expiry | Ed25519 signature |
| `SHA256SUMS`, `SHA256SUMS.sig` | Digests of every other file except these two | Ed25519 signature |
| `sbom.cdx.json` | CycloneDX component list | Signed checksum list |
| `mondoir-v7-{linux,darwin}-{amd64,arm64}` | Host tool with the public key built in | Signed checksum list |
| `vX.Y.Z.tar.gz` | GitHub's archive of the tag, compared file by file before signing | Signed checksum list |

No container image is part of a release: the images are built on your server from the signed source. The darwin binaries are built for completeness; host staging is supported on Linux only.

The public commit that the manifest names records, in its message, the private development commit and the digest of the exported file list.

## Trusting the first installation

A checksum downloaded next to a file proves only that the two match. Before the first use, compare the public key and its SHA-256 fingerprint from at least two places the publisher controls, one outside GitHub. Then run `scripts/verify-bootstrap.mjs` from source you reviewed, not from the download. It checks the signatures, commit, version and files against that key. The current key and fingerprint are in the [README](README.md#release-signing-key).

## Trust root and its lifecycle

| Rule | How it works |
| --- | --- |
| One channel | The repository is compiled into the host tool and the application. No setting, database value, variable, redirect or release text can change it. |
| Pinned key | One Ed25519 public key is compiled into the host tool (protocol 7). A release cannot bring its own key. |
| Target identity | The signed manifest names repository, version, tag, commit and archive digest. Any disagreement is refused. |
| Expiry | The signed manifest lapses 365 days after signing. Discovery, staging and upgrade then refuse it. Rollback and recovery do not depend on it. Keep the host clock correct. |
| No downgrade | The installed version and the highest accepted version are floors. A second commit with a used version is refused. |
| Discovery is not verification | The application only reads the public release list. Only the host tool checks signatures, and only the operator installs. |
| Compatibility | A different protocol number is refused. A change to the signed format needs a new protocol and a transition. |
| Planned key rotation | Announce the new key and its fingerprint through two places the owner controls, one signed with the old key. The operator installs a host tool built with the new key by the manual verification route, and keeps the version floor. |
| Revocation after compromise | Stop releasing, announce it outside the release channel, and tell operators not to upgrade. Then rotate. An installed tool cannot learn of a revocation by itself. |
| Release lapse | If no release was made for a year, publish a higher version. Never re-sign or replace published assets. |

Limits: within the validity period, someone who controls delivery can still hide a newer release. A stolen signing key or a compromised host or build is not prevented by these rules. The model follows the replay, freeze, downgrade and mix-and-match threats described by [The Update Framework](https://theupdateframework.io/docs/security/) without implementing it.

## Operator path

Do not run an old polling daemon. Use the matching verifier shipped in the trusted installation from the same GitHub Release. The source build alone has no approved trust anchor and cannot authorize a release. Do not import a candidate key, policy, signature or archive manually. Keep the installation identity and private runtime settings outside application-controlled directories as described in the host recovery procedure.

The operator's `discover` command queries the latest published stable release in `mondoir/art-collection-management`. It downloads the manifest and signature, checksums and signature, inventory and named source archive. It authenticates the immutable Git commit, repository, tag, version, digest and archive contents before preparing host-only state. A Super Admin must approve the specific short-lived offer from `prepare` or `prepare-large`. Only then can the operator `stage` it. `upgrade` captures and checks a recovery point before isolated migration and cutover. A failed trial rolls back. Preserve recovery artifacts and use `recover` if interrupted. See [operator recovery](OPERATOR-RECOVERY.md). Do not enable unattended execution.

## Maintenance

Resolve each action's reviewed upstream release to its full Git commit. Inspect each multi-architecture image index with `docker buildx imagetools inspect`. Replace the matching immutable references in both workflows, the Dockerfile, Compose and rehearsal scripts together. Re-run type checks, all dependency and image scans, host tests, browser checks, and both prior-version upgrade paths before review. Never resolve mutable refs at deployment time.

Database startup holds a PostgreSQL transaction lock while checking and applying the versioned SQL. Historical filename-only records are adopted only against the frozen baseline checksums. These hashes establish the packaged bytes, not proof that an old server ran those exact bytes. Never edit a historical file or its baseline. Add a new numbered migration. On disagreement stop, preserve a snapshot, compare with the trusted release, and recover the prior consistent installation instead of changing the ledger by hand.

The shipped database runs directly as the postgres user, not root. Use named volumes owned by that user. Preserve backups and check ownership before upgrading nonstandard storage. Do not recursively change permissions on a live installation. The upgrade keeps the old database image for rollback. Rebuild and scan the pinned base with current Alpine security packages when refreshing release inputs.
