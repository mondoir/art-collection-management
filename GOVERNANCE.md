# Maintainer guide

Mondoir maintains the self-hosted distribution. This guide sets review requirements; it does not assert that GitHub has enforced every setting. The owner controls legal terms, signing, visibility, releases, channel changes and retirement of old endpoints.

## Reviewing a contribution

1. Follow [the code of conduct](CODE_OF_CONDUCT.md). Redirect sensitive reports to [private reporting](SECURITY.md). Do not copy sensitive content into issues or CI output.
2. Identify authors, modified files and imported work. Check the contributor's own explicit confirmation under [CLA section 5](CLA.md#5-acceptance) and record its link and the agreement revision. A submitted PR alone is insufficient. Hold contributions with uncertain rights, disputed authority or missing acknowledgement for owner review. Do not sign for another person.
3. Check attribution against [the notices](THIRD_PARTY_NOTICES.md). For assets record the source, author, applicable grant, required credit and exact file digest. Inspect dependencies, including nested notices, against the lockfile and produced inventory. Keep confidential grants outside the public repository. Missing rights block public distribution.
4. Verify the reproduction and regression test, including permission boundaries, currency precision, translations, migration and recovery impact as applicable. Use disposable test databases. Check the full diff including workflows, generated files, lockfiles and binary changes. Never run contributor code with secrets or privileged credentials.
5. Require current checks and required independent reviews at the exact head, resolve conversations, merge through normal branch controls and check main. Do not override a block or count self-review as approval. Preserve the change description and [changelog](CHANGELOG.md).

## Release and recovery

Check live branch and tag protection, repository permissions, least-privilege CI, environment reviewers, secret handling and immutable release settings before release. Record evidence, not just configuration files. Verify the upgrade path and [recovery plan](OPERATOR-RECOVERY.md) for the exact build. Obtain owner authorization separately for each external action. Follow [release controls](RELEASE-SAFETY.md). Never replace a published asset to correct an error. Keep historical releases and operator evidence intact.

## Issues and discussions

Questions and ideas go to Discussions. Reproducible, non-sensitive defects and agreed work go to Issues, through the issue forms. Security reports never go to either: use [private reporting](SECURITY.md).

A maintainer triages new reports: confirm it is not sensitive, ask for a reproduction, label it, and close duplicates with a link. Response times are not guaranteed.

## Optional sponsorship

See [SPONSORS.md](SPONSORS.md) for the policy and disclosures.

Only enable a funding link after the project owner approves the exact destination and the maintainer verifies that it works and the account is eligible. Do not list a sponsor without evidence of actual support and permission to display the agreed name and artwork. Use one approved source for any acknowledgement across the website and application. Do not add tracking parameters, pixels or third-party scripts.
