# AlUmmahNowUI

المواقع العامة للأمة الآن في مساحة عمل npm واحدة: موقع www.alummahnow.net، ومواقع العلماء على alummahnow.org ونطاقاتهم الخاصة، وموقع المطوّرين alummahnow.dev، مع الكود المشترك بينها. مبنية بـ Astro وتُنشر على Cloudflare Workers.

Al Ummah Now's public sites as one npm workspace: the public website, the scholar sites and the developer site, all on Astro and Cloudflare Workers, with the code they share. It is the front door of the platform; the videos themselves play on the videos site built from [AlUmmahNow](https://github.com/Al-Ummah-Now/AlUmmahNow), and the editorial content is written by staff in [AlUmmahNowCMS](https://github.com/Al-Ummah-Now/AlUmmahNowCMS).

- Live: [www.alummahnow.net](https://www.alummahnow.net) · [alummahnow.dev](https://alummahnow.dev)
- Developer site for the whole project: [alummahnow.dev](https://alummahnow.dev)
- Documentation for every repository: [AlUmmahNowWiki](https://github.com/Al-Ummah-Now/AlUmmahNowWiki)

## What it builds

| Path | Site | How it runs | Worker |
|---|---|---|---|
| [`apps/www`](apps/www/README.md) | [www.alummahnow.net](https://www.alummahnow.net) (the apex `alummahnow.net` redirects here) | Astro 7 SSR on Cloudflare Workers, Tailwind 4 | `al-ummah-now-www` |
| [`apps/sites`](apps/sites/README.md) | Scholar sites on `<slug>.alummahnow.org` and scholars' own domains | Astro on Cloudflare Workers, one Worker for every site, Cloudflare for SaaS for own domains | `al-ummah-now-sites` |
| [`apps/dev`](apps/dev/README.md) | [alummahnow.dev](https://alummahnow.dev) | Static Astro on Workers static assets: no Worker script, no bindings, no cookies; `www.alummahnow.dev` redirects here from its own small Worker | `al-ummah-now-dev`, `al-ummah-now-dev-www` |
| `packages/render` | Code both dynamic apps render with: themes, sealed cookies, embed URLs, markdown, HTML edge cache, the shared header | TypeScript source imported by relative path; nothing is built | — |

Each app has QA and stage environments next to production (`-qa` and `-stage` Workers). Every site is in English and Arabic, right-to-left throughout, with light and dark modes. Each app's own README has the details; this one covers the workspace.

## Features

**www.alummahnow.net**

- What the platform is and where to go next (videos, profile, sign-in), plus editorial content from the CMS: pages, articles, curated videos and scholars.
- Content fallback chain: a fresh edge-cache entry, the CMS (2.5 s timeout), a stale entry, a last-known-good KV snapshot, then built-in content. Pages still render when the CMS is down, and `/healthz` says which source served them.
- A home timeline of posts and videos read from a KV namespace the CMS writes, with a no-JavaScript "Load more".
- Search that works as a plain GET form and is enhanced into an ARIA combobox with CMS suggestions, recent searches and Arabic normalisation.
- Video embeds as facades (thumbnail, real play button, iframe on click); raw HTML in CMS markdown is never rendered.
- Sign-in as a public OAuth client with PKCE, an encrypted session cookie, and a header menu for Profile, Videos, CMS (staff roles) and Sign out.
- Draft preview for CMS editors, with the preview token kept out of the address bar, and a newsletter sign-up with double opt-in handled by the videos admin API.
- The site theme the admin picks in videos admin (one of four built-in Fanous themes), rendered server-side so the first paint is right; Light or Dark is each visitor's own choice.
- Scholar pages hand their canonical URLs to the scholar's site when one is live.
- Arabic pages show Eastern Arabic numerals (٠–٩) in every formatted value; English shows 0–9.

**Scholar sites** (`apps/sites`)

- One Worker resolves the host to a site's configuration, keeps the last good one in KV so a site still renders in its own theme during an API outage, and serves site pages, the home page's blocks, About and lists in the site's theme, with its logo, favicon, menu and title template.
- Path redirects set in Studio, canonical URLs per host (watch pages are canonical on the videos site for a subdomain site and on the site for an own domain), and sitemaps split into index and page files.
- Sign-in through the auth server with a host-only session cookie; no cookie ever carries a `Domain`.
- Security headers per environment: a CSP without inline script, HSTS on `alummahnow.org`, `noindex` outside production.

**alummahnow.dev** (`apps/dev`)

- The project site for developers, contributors and partners, in English and Arabic, light and dark, with every claim sourced from the code or the wiki.
- Feature statuses shown only from the wiki's feature registry, read at build time and pinned to its commit.
- Per-environment `robots.txt`, CSP headers and redirects written onto the same static build.

## Develop

Node 22+. Install once at the root, then run each app's scripts from its folder.

```sh
npm ci
cd apps/www && npm run dev        # :4321 (apps/sites :4322, apps/dev :4323)
npm run preview                    # the built Worker under wrangler dev
```

The same checks CI runs (`.github/workflows/ci.yml`), per app:

```sh
npm run lint
npm run typecheck                 # astro check + the TypeScript scripts
npm test                          # Vitest
npm run check:config              # wrangler.jsonc against scripts/environments.ts
npm run build
npx wrangler deploy --dry-run -c wrangler.jsonc --outdir dist-dry/production
npx wrangler deploy --dry-run -c wrangler.jsonc --env stage --outdir dist-dry/stage
npx wrangler deploy --dry-run -c wrangler.jsonc --env qa --outdir dist-dry/qa
npx playwright install chromium webkit && npx playwright test
```

App-specific checks:

```sh
# apps/www
npm run check:fanous && npm run check:posts && npm run check:page-blocks   # vendored themes, post schema, blocks match their locks
E2E_FEATURES_OFF=1 npx playwright test --project=desktop --project=iphone  # optional features off
# apps/sites
npx playwright test                     # built Worker + e2e/stub-api.ts (api-videos and auth stand-in)
SITES_FEATURES_OFF=1 npx playwright test --project=desktop
# apps/dev
npm run registry && npm run check:dist  # feature registry; build has every page the smoke expects
npm run e2e                              # Playwright with axe
```

Repository-wide checks, from the root:

```sh
node scripts/check-cookie-domains.mjs            # no app sets a cookie Domain (fails the release otherwise)
node scripts/check-committed-secrets.mjs         # no tracked .dev.vars/.env or credential pattern
python3 scripts/scan-artifacts-for-secrets.py --self-test
```

Playwright starts `wrangler dev` itself against the local stubs, so no CMS or auth server is needed. Screenshots land in `e2e-artifacts/` and `test-results/`, and are scanned for secrets before they are uploaded.

## Layout

```
apps/www/            www.alummahnow.net (Astro, Cloudflare Worker): src/worker.ts, pages/[locale], lib/, i18n/, e2e/, com-redirect/ (alummahnow.com → www Worker)
apps/sites/          scholar sites Worker: worker.ts, host → site, site pages, sitemaps, e2e/stub-api.ts
apps/dev/            alummahnow.dev (static): pages/[lang], i18n, scripts/registry.ts, env-files.ts, www-redirect/ (www → apex Worker)
packages/render/     shared TypeScript: themes, nav, format.ts, markdown, html-cache, session, urls
scripts/             check-committed-secrets.mjs, check-cookie-domains.mjs, scan-artifacts-for-secrets.py, release/
docs/                security, media
.github/workflows/   ci, deploy-qa, release, rollback, dev-registry, local-stack-bundle, sites-zone, committed-secrets
```

Wrangler configs: the top level of each `wrangler.jsonc` is production; `env.stage` and `env.qa` follow. Custom domains only.

## Deploy

Nothing is deployed by hand. Merging to `main` deploys QA only; a tag moves stage and production.

- **QA** (`deploy-qa.yml`, every push to `main`): per app, the config and secrets checks, `npx wrangler deploy -c wrangler.jsonc --env qa`, then the release smoke. Playwright against QA runs only when started by hand, and against stage only inside a release.
- **Stage, then production** (`release.yml`, from a `vYYYY.MM.DD` tag on `main`, or `vYYYY.MM.DD.N` for a later release that day; a manual run on `main` is stage only):
  - `resolve`: a valid tag on `main`, else nothing deploys.
  - **www**: checks and one build → stage (`npm run check:secrets -- --env stage`, then `npm run release:promote -- --env stage`: upload the version, smoke it with 0 % traffic through a version override, move to 100 %, smoke; then Playwright against stage) → production (environment `production`, a tag-still-points-here guard, the same promote with automatic rollback, a smoke that includes apex → www, `release-result.json`, a rollback dry run).
  - **sites**: checks and build → stage (`wrangler deploy --env stage`, secrets check, smoke) → production (deploy, smoke, `wrangler rollback` on a failed smoke).
  - **dev**: registry, checks, build and `check:dist` → stage (zone check, deploy, smoke) → production. The www → apex redirect Worker goes the same way in its own jobs.
- **Rollback** (`rollback.yml`, manual): www's previous or a given version, then smoke. Locally `npm run release:rollback -- --env production [--to <version-id>] [--dry-run]` in `apps/www`.
- **Dev site registry** (`dev-registry.yml`, every three hours and by hand): rebuilds alummahnow.dev from `main` for QA when the wiki's feature registry has moved; stage and production get it by re-running the latest tag's release job, so production still moves only from a tag.
- **Local-stack bundle** (`local-stack-bundle.yml`, on every release tag): the prebuilt www Worker, its config and assets as a pre-release asset, which AlUmmahNow's local end-to-end stack downloads and verifies instead of checking this repository out.
- **Sites zone** (`sites-zone.yml`, by hand): the one-time `alummahnow.org` setup and a read-only check of what the release token may do there.

Deploy rules: production is released only by CI, only from `main`, only from a tag. Never move a tag; re-run its workflow or cut a new one. www binds the CMS Worker of the same environment, so a new environment needs its CMS Worker released first.

## Connections

- **AlUmmahNowCMS**: content through the CMS public API (service binding in production, stage and QA), the home timeline feed, draft previews, and the post schema and page blocks vendored by `scripts/sync-posts.ts` and `scripts/sync-page-blocks.ts`.
- **AlUmmahNow**: api-videos for video metadata, scholar site lookups (`by-host`, `by-channel`), the newsletter internal API and the site theme; the Fanous themes vendored by `scripts/sync-fanous.ts`; the local-stack bundle it consumes for its own end-to-end runs; the app icons (`packages/app-icons`) that `public/icons` are generated from.
- **AlUmmahNowAuth**: the OAuth 2 + PKCE issuer behind sign-in on www and the scholar sites.
- **AlUmmahNowWiki**: the feature registry alummahnow.dev shows.

## Licence

There is no licence file in the repository, so the code is not licensed for reuse. Security reports go through GitHub's private vulnerability reporting; see [`SECURITY.md`](SECURITY.md).

## Release notes & reload bar (`AUN-RELEASE-NOTES`)

- `.github/workflows/release-note-check.yml` (`apps/www/scripts/release/check-pr-release-note.ts`) runs on every PR (`opened`, `edited`, `synchronize`, `reopened`) and requires `Release note: <plain English>` + `Release note (ar): <plain Arabic>` (or `Release note: none` for internal-only changes; Dependabot counts as `none`) whenever product code changes.
- After `production` succeeds in `.github/workflows/release.yml`, `publish-release-notes` runs `apps/www/scripts/release/publish-release-notes.ts publish` to attach schema-v1 `release-notes.json` (product `"www"`) and readable markdown to the tag's GitHub Release (skipping `none` and Dependabot PRs, preferring user-facing `feat` notes).
- `.github/workflows/rollback.yml` (production, non-dry-run) runs `publish-release-notes.ts rollback` to mark the GitHub Release and `release-notes.json` as `rolled-back`.
- Historical `AlUmmahNowUI` releases prior to `release-notes.json` are backfilled with bilingual summaries and highlights in `AlUmmahNowCMS` (`src/lib/release-notes/history.json`).
- `apps/www` embeds `APP_VERSION` at build time (`<meta name="app-version">`), serves an edge-cached `GET /version.json` (`Cache-Control: no-cache`, `Cloudflare-CDN-Cache-Control: public, max-age=60`, `ETag` / `304`, zero KV/CMS I/O), and shows the non-blocking Bunny-style reload bar (`apps/www/src/scripts/version-prompt.ts`) with **Reload** and **Later** (no "What's new" button for public visitors).

## Links

- Al Ummah Now: [www.alummahnow.net](https://www.alummahnow.net) and [videos.alummahnow.net](https://videos.alummahnow.net)
- How it is built: [alummahnow.dev](https://alummahnow.dev)
- Documentation for every repository: [AlUmmahNowWiki](https://github.com/Al-Ummah-Now/AlUmmahNowWiki)
