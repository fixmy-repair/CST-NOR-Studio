# C.S.T. NOR Studio

[Open C.S.T. NOR Studio](https://cst-nor-studio.newmecha.workers.dev/) for PS5 NOR analysis, SPI programming, UART diagnostics, and error-code lookup. The [community Research workspace](https://cst-nor-studio.newmecha.workers.dev/#research) accepts console cases, observations, repair reports, and votes without accounts.

NOR analysis runs on your device. The community database stores the text you submit publicly. Share a link to a redacted GitHub Markdown note when a case or repair has supporting evidence.

## Evidence

The [evidence index](docs/evidence/README.md) contains the current published notes. Cite a specific Markdown file and use a commit permalink when the finding needs a stable reference. A community vote indicates that a report was useful to a reader. Verification depends on the underlying evidence.

The [live catalog receipt](https://cst-nor-studio.newmecha.workers.dev/catalog-release.json) links to the revision used in the deployed workbench. The [provenance guide](docs/evidence/catalog-provenance.md) explains how to verify it.

## Run locally

Use Node.js 22.22 or newer.

```sh
cd web
npm ci
npm run check
npm test
npm run build
npx wrangler d1 migrations apply COMMUNITY_DB --local
npx wrangler dev --local
```

The source includes the sanitized catalog snapshot used by the public app. The local Wrangler configuration creates a development database for community posts. Select your own bindings to deploy another instance.
