# Development

Use a separate checkout and an empty, disposable PostgreSQL 16 database. Never point a development copy or a schema push at a collection. For production use only the [versioned migration process](RELEASE-SAFETY.md#maintenance).

Use Node.js 24, pnpm 10.34.10 and Bash. Run from the repository root:

```bash
pnpm install --frozen-lockfile
pnpm run typecheck
pnpm run build
```

[CI](.github/workflows/ci.yml) also checks the host updater, installs the application with Docker and scans the images. The maintainers run their full test suites, upgrade rehearsals and browser checks in a private repository before a change is published here, so describe in a pull request how you checked your change.
