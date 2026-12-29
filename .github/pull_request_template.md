## Summary

<!-- Describe what this pull request changes and why. -->

Link the issue and describe the previous and new behaviour. Use synthetic examples only. For suspected vulnerabilities follow [private reporting](https://github.com/mondoir/art-collection-management/blob/main/SECURITY.md) instead of submitting a PR.

## Testing

- [ ] `pnpm run typecheck` passes
- [ ] `pnpm --filter @workspace/api-server run build` passes
- [ ] `PORT=8080 BASE_PATH=/ pnpm --filter @workspace/art-collection run build` passes

- [ ] Listed regression tests, results and any untested paths.

## Impact and review

Explain any items that do not apply. Do not attach secrets, live records, personal data or backups.

- [ ] Checked schema and versioned migrations, backup compatibility, restore and rollback.
- [ ] Checked translations, locale formats, currency precision, RTL and keyboard accessibility.
- [ ] Reviewed server permissions, privacy, security and exposure in logs and exports.
- [ ] Updated documentation, changelog and third-party notices where affected.
- [ ] Requested maintainer review and identified any unresolved risks.

## Contributor License Agreement (CLA)

- [ ] I have read [CLA.md](https://github.com/mondoir/art-collection-management/blob/main/CLA.md) and agree to license my contribution under the Mondoir Contributor License Agreement.
