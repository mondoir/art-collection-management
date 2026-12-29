# Third-party notices

The [project licence](LICENSE) does not replace the terms of dependencies, fonts, artwork or data. Preserve [NOTICE](NOTICE) and applicable copyright, attribution, permission and warranty texts with distributions.

## Material in the source

Paths below are relative to `artifacts/art-collection/public/` unless noted.

| Material | Origin and scope |
| --- | --- |
| `logo.png`, `apple-touch-icon.png`, `favicon.svg`, `favicon.ico`, `favicon-32x32.png` | Mondoir branding. No independent right to reuse marks is granted. |
| `artworks/bronze-vessel.jpg`, `artworks/ceramic-charger.jpg`, `artworks/desert-nocturne.jpg`, `artworks/wind-towers-photo.jpg` | Simple shapes drawn for this project by a script in the maintainers' repository. No third-party picture, photograph or generator output. |
| `docs/screenshots/` at repository root | Captured from this application with invented records and pictures drawn by the capture script. |
| `fonts/uae-dirham-sign.ttf` | Single glyph for U+20C3, drawn for this project from plain shapes and covered by the project licence. The sign it depicts is the UAE Central Bank's currency symbol and is used only to denote amounts in dirhams. |
| `.github/social-preview.png`, the `.github/` SVG badges and buttons | Original geometric illustration and text labels. No third-party artwork or font binaries embedded. |
| `.github/valuation-preview.png` at repository root | Cropped output from this application using synthetic report totals, with no artwork or personal details. |
| `lib/currency-catalogue.mjs` at repository root | Code and minor-unit facts from [SIX, ISO 4217 Maintenance Agency](https://www.six-group.com/en/products-services/financial-information/data-standards.html), List One (17 September 2026) and List Three (1 January 2026). Only these facts are included, grouped for validation and display. |

[Code of conduct](CODE_OF_CONDUCT.md) adapted from [Contributor Covenant 2.1](https://www.contributor-covenant.org/version/2/1/code_of_conduct.html), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Adaptations include project contact and condensed enforcement guidance.

## Dependencies

[Package declarations 1](DEPENDENCIES-1.md) and [2](DEPENDENCIES-2.md) identify 357 unique installed package versions including development tools on Linux x86-64. The index links to packaged notices where present. It is neither a binary distribution licence bundle nor a complete inventory of other platforms. Entries marked **Check upstream** ship no licence file in their download; their declared licences are MIT, Apache-2.0 or the Unlicense. Match dependencies to [the lockfile](pnpm-lock.yaml) and the actual delivered files.

- React, Vite, Express and other MIT components: carry the applicable copyright and permission text. Keep BSD and ISC conditions and disclaimers, including non-endorsement clauses where present. Lucide includes Feather portions by Cole Bemis (2013 to present, MIT) and work by Lucide Icons and Contributors (2026, ISC). Keep both notices.
- For Apache-2.0 components, include the licence, preserve applicable notices including upstream NOTICE content and mark modified files. Retain the complete Python licence history for `argparse` and the separate terms identified in the index for other packages.
- [Can I use](https://caniuse.com/) browser data by Alexis Deveria and contributors, compacted by [caniuse-lite](https://github.com/browserslist/caniuse-lite), is [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Retain attribution and links, identify changes and do not suggest endorsement.
- [Lightning CSS](https://github.com/parcel-bundler/lightningcss/tree/v1.33.0) and its Linux native package declare [MPL 2.0](https://www.mozilla.org/MPL/2.0/). Keep covered source and changes under MPL. If distributing executables containing covered files, tell recipients where to obtain the matching covered source, including modifications.

The application image carries `LICENSE`, `NOTICE`, this file and `/app/third-party/`, the licence texts of installed packages. Texts that a package leaves out of its download are taken from its upstream repository and kept in `licences/upstream/`. `third-party/MISSING.txt` lists what is still without a text: build tools and platform binaries at the time of writing, plus the carousel library, which no shipped screen imports.

No prebuilt images are distributed: each installation builds them itself from the upstream Node.js, PostgreSQL and Alpine sources, which keep their own terms.
