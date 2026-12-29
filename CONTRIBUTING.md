# Contributing to Mondoir Collection Manager

Thank you for helping improve Mondoir Collection Manager for museums, galleries, archives, and collectors worldwide.

## Before You Start

1. **Contributor License Agreement (CLA):** All pull requests require agreement to our [Contributor License Agreement](./CLA.md). Review the copyright and patent grants, including alternative commercial and managed-service licensing. Confirm employer permission where relevant. Use the explicit checklist or comment in [section 5](CLA.md#5-acceptance). Opening a PR alone is insufficient.
2. **Scope:** Keep pull requests focused on one logical change (a bug fix, translation improvement, accessibility fix, or well-scoped feature).
3. **Discuss large changes first:** Open a GitHub Issue before implementing major architectural changes or adding new dependencies.

## Reporting and review

Choose a [report form](https://github.com/mondoir/art-collection-management/issues/new/choose) for bugs, features, translations and accessibility, or documentation. Include the version, redacted environment, steps, observed outcome and expected result. Do not post sensitive reports. Labels do not restrict visibility. Maintainers apply the accessibility label to relevant language and access reports and use private channels for security triage.

[Code owners](.github/CODEOWNERS) cover all paths. Request review on the final revision, address feedback and rerun affected checks. Authorship or ownership does not constitute independent approval. See [review requirements](GOVERNANCE.md).

## Development Workflow

1. Create a fork where available or use an authorized branch. Start a branch from `main`.
2. Install dependencies with `pnpm install --frozen-lockfile` (Node.js 24 and pnpm 10.34.10).
3. Follow the [code of conduct](CODE_OF_CONDUCT.md). Say how you [checked the change](DEVELOPMENT.md) and document it. Use synthetic data. Include provenance, licence and attribution for new material. See [maintainer review](GOVERNANCE.md).
4. Run verification checks before opening your PR:
   ```bash
   pnpm run typecheck
   pnpm --filter @workspace/api-server run build
   PORT=8080 BASE_PATH=/ pnpm --filter @workspace/art-collection run build
   ```
5. Open a pull request against `main` using the PR template.

## Security Issues

Do not submit security vulnerabilities as public issues or pull requests. Please follow [SECURITY.md](./SECURITY.md) and email `gm@mondoir.com`.
