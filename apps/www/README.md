# www.alummahnow.net

The public front door of **Al Ummah Now / الأمة الآن**, an Islamic video and community
platform. It shows what the platform is, where to go next (videos, profile, sign-in), and
editorial content (pages, articles, curated videos) written by staff in the CMS
([AlUmmahNowCMS](https://github.com/Al-Ummah-Now/AlUmmahNowCMS)).

Astro 7 (SSR) on Cloudflare Workers, Tailwind 4, English and Arabic (RTL) throughout.

- Spec: [`docs/SPEC.md`](docs/SPEC.md). Plan: [`docs/PLAN.md`](docs/PLAN.md).
- CMS contract consumed here: [`docs/CMS_PUBLIC_API.md`](docs/CMS_PUBLIC_API.md).

## Environments

| Env | URL | Worker | CMS | Auth |
|---|---|---|---|---|
| production | https://www.alummahnow.net (apex `alummahnow.net` 301s here, path and query kept) | `al-ummah-now-www` | `al-ummah-now-cms` | https://auth.alummahnow.net |
| stage | https://www.stage.alummahnow.net | `al-ummah-now-www-stage` | `al-ummah-now-cms-stage` | https://auth.stage.alummahnow.net |
| QA | https://www.qa.alummahnow.net | `al-ummah-now-www-qa` | `al-ummah-now-cms-qa` | https://auth.qa.alummahnow.net |

`wrangler.jsonc`: the top level is **production**; `env.stage` and `env.qa` below it. Custom
domains only (`workers_dev: false`). `npm run check:config` checks the file against
`scripts/environments.ts`.

Bindings per env: `CMS` (service binding to the env's CMS Worker), `CONTENT_SNAPSHOT` (KV,
last-known-good CMS JSON, written only by the `*/5 * * * *` cron), `FEED` (KV, the home timeline,
written only by the CMS feed job; www only reads it), `ASSETS`, `CF_VERSION_METADATA`. Vars: `APP_ENV`, `SITE_URL`,
`AUTH_URL`, `WWW_CLIENT_ID`, `VIDEOS_WEB_URL`, `VIDEOS_API_URL`, `PROFILE_URL`, `CMS_PUBLIC_URL`,
`ADMIN_API_URL` (the videos admin API, read for the site theme).

### Secrets

| Where | Name | Purpose |
|---|---|---|
| each www Worker | `SESSION_SECRET` | 64 hex chars (`openssl rand -hex 32`); AES-GCM key of the session and sign-in cookies. `npx wrangler secret put SESSION_SECRET [--env stage\|qa]`. Never printed or committed. |
| Secrets Store (binding `INTERNAL_API_KEY`) | `internal-api-key` / `-stage` / `-qa` | the videos admin API's internal key (the same secret admin-api reads); the newsletter form, confirm and unsubscribe pages call `/internal/newsletter/*` with it. A store binding, not a Worker secret, so the deploy token needs Secrets Store read. Local dev and E2E use the stub's key (`e2e/stub-newsletter.ts`). |
| GitHub Actions | `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | deploys, promotes, rollbacks, secrets check |
| GitHub Actions | `QA_SEED_PASSWORD`, `STAGE_SEED_PASSWORD` | optional E2E sign-in with the seeded QA/stage accounts |

The list lives in `scripts/secrets-manifest.ts`; `npm run check:secrets -- --env <env>` runs before
every QA deploy and every promote.

## How it works

- **Content** comes from the CMS public API v1, server-side, through the service binding (local
  dev: `CMS_PUBLIC_URL`). The chain when the CMS is slow or down: fresh Cache API entry (60 s) →
  CMS (2.5 s timeout) → stale Cache API entry (≤ 10 min) → KV snapshot → built-in content
  (`src/content/fallback/{en,ar}.ts`). Pages still render 200; `X-Content-Source` says which
  (`cms|cache|snapshot|builtin`) and `/healthz` reports `cms: degraded`.
- **Home timeline** (`src/lib/feed.ts`, `src/components/Timeline.astro`): the CMS-managed feed of
  posts and videos, newest first under day headings. It is read from the `FEED` KV namespace, never
  from the CMS on the request path: the first page is one KV read (the head), "Load more"
  (`?before=<cursor>`, a plain link without JS) normally one more. The CMS rebuilds only the
  week buckets a change touches (docs/CMS_PUBLIC_API.md "Home timeline feed"). A missing or
  unreadable head → the CMS posts list (the fallback chain below); `/healthz` reports
  `feed: ok|missing` and `X-Feed-Source: feed|fallback` says which a page used. `FEED` is its own
  namespace, not a prefix in `CONTENT_SNAPSHOT`: one writer per namespace (the CMS writes `FEED`,
  www's cron writes `CONTENT_SNAPSHOT`), each can be purged or rebuilt alone, and the config check
  pins each binding separately.
- **HTML** for locale pages is edge-cached (Cache API, `s-maxage=60`, `stale-while-revalidate=600`).
  Signed-in state is fetched client-side from `/auth/me`, so the HTML is the same for everyone.
- **Search** (`src/components/SearchBox.astro`, `src/scripts/search-combobox.ts`,
  `src/pages/[locale]/search.astro`): every search box is a GET form to `/{l}/search` (works without
  JS), enhanced into an ARIA 1.2 combobox: suggestions from the CMS as you type (debounced, stale
  requests aborted, grouped, matches marked with the same Arabic normalisation as the CMS), recent
  searches per viewer in localStorage (removable, "Clear recent searches"). No suggestions when the
  CMS doesn't answer; the full search page still works. Inventory: the header box (every page) and
  the box on the search page. **Videos** come from the videos API's search index
  (`src/lib/search/videos.ts`): up to 3 video suggestions in the box (`/api/search/suggestions?types=video`,
  straight from the browser) and up to 6 videos on page 1 of the search page (`/api/search?type=video`,
  server-side), each linking to its watch page, plus "All videos for …" on the videos site's own search.
  No answer from the videos API: no videos, the posts still show.
- **Scholar sites** (`src/lib/scholar-site.ts`, AUN-SCHOLAR-SITES SS6/SS7): `GET {VIDEOS_API_URL}/api/sites/by-channel/:id`
  (cached 5 min) says whether a scholar's primary channel has a live site. The pages never change for it: the
  scholar page stays the full page (profile, posts, videos) and a post referencing the channel's community post
  still renders. Only the head moves: the scholar page's canonical and og:url are the site's home page
  (`https://{host}/{default}/`, hreflang on its languages), the post's are the site's post page
  (`https://{host}/{l}/posts/{id}/`), and the sitemap leaves both out. A failed lookup keeps www canonical.
- **Videos**: metadata from the videos API; only items it returns as public render (others are
  skipped and logged). `src/lib/embeds.ts` is the only place that builds videos-site URLs. Embeds
  are facades: thumbnail plus a real play button; the iframe loads on click. CMS markdown can embed
  a video with `::video[VIDEO_ID]` on its own line. Raw HTML in markdown is never rendered.
- **Sign-in**: public OAuth client with PKCE (S256). `/auth/login` → auth `/authorize` →
  `/auth/callback` (token exchange, JWKS verification) → an encrypted `__Host-aun_www` cookie
  holding `{ sub, name, email, roles, exp }` for 8 h, and the user's access + refresh tokens sealed
  inside it (never readable by the page; sign-out revokes the refresh token).
- **Continue watching** (`src/components/ContinueWatching.astro`, `src/lib/continue-watching.ts`, UI#4):
  a strip of cards inside the home hero, under its "Continue watching" button, for a signed-in browser
  (the home stays the hero, then one list). The HTML ships it hidden (same
  for everyone, edge-cached); the browser fills it from `/auth/continue-watching`, which refreshes the
  15-minute access token when needed and reads the videos API's `/api/continue-watching` (hidden while
  watch history is paused). Each card opens the watch page on the videos site, where the player resumes. The header menu shows
  Profile, Videos, CMS (Super Admin, Admin, Moderator only) and Sign out.
- **Draft preview** (`src/lib/preview.ts`, `src/pages/preview/`): the CMS editor's "Preview on
  site" lands on `/preview?token=…`, which moves the token into an HttpOnly cookie for that one row
  (`__Host-aun_preview_{kind}_{id}`, until the token's expiry) and 303s to `/preview/{kind}/{id}`,
  so the token never stays in the address bar, history, links or analytics. That page fetches the
  row from the CMS preview API (the CMS verifies the token every time) and renders it with the same
  article components and layout as the live page, plus a "Preview — not published" banner.
  Responses are `private, no-store, no-transform` (no edge cache, no analytics beacon injection),
  `noindex`, `Referrer-Policy: no-referrer`; broken, expired or deleted links get friendly pages.
- **Newsletter** (`src/lib/newsletter.ts`, UI#6): a sign-up form in every page's footer and on
  `/{l}/newsletter/`. The videos admin API stores, confirms (double opt-in) and sends through its
  mail queue (AlUmmahNow `docs/features/newsletter.md`); www only forwards with the internal key
  and the visitor's IP. Same answer for every address. Works without JavaScript (POST → 303 `?s=`);
  Cloudflare Turnstile loads only when the admin API asks for a check. The confirm and unsubscribe
  links change nothing on GET (mail scanners) and act on a button POST; unsubscribe also takes the
  RFC 8058 one-click POST. Those pages are `no-store`, `noindex`, `no-referrer`.
- **Site theme** (`src/lib/site-theme.ts`, UI#54): www follows the theme the admin picks for the
  whole site (videos admin → Site theme), one of the four built-in Fanous themes (Fawanees,
  Lantern, Zujaj, Nahas; `src/lib/site-themes.generated.ts`, synced from AlUmmahNow by
  `scripts/sync-fanous.ts`). The Worker reads `GET <ADMIN_API_URL>/public/site-theme`, cached per
  isolate for 30 s with a background refresh, and the server renders it as `<html data-theme>`, so
  the first paint is right. The theme is part of the HTML cache key, so a change reaches every
  page within about a minute with no deploy. Any failure, or a custom theme from the admin's theme
  builder, renders the default (Fawanees) and that page is not cached. Light / Dark is
  separate: a header toggle with no "System" option; the first visit follows the device, then each
  visitor's last choice in localStorage (`src/lib/theme-mode.ts`). On QA, stage and local,
  `?theme=<id>` previews a built-in theme for one request.
- **Edge** (`src/worker.ts`): apex → www 301, `/` → `/en/` or `/ar/` (cookie, then
  `Accept-Language`), CSP without `unsafe-inline`, HSTS, `frame-ancestors 'none'`, and
  `X-Robots-Tag: noindex` off production.

```
src/
  worker.ts            edge wrapper around Astro
  pages/               [locale]/ (home, articles, videos, CMS pages, rss), auth/, healthz, sitemap, robots, 404, 500
  lib/                 server-side modules: cms + snapshot-writer (fallback chain), feed + timeline,
                       blocks, cards, list-page, body + markdown, picture + images, videos + embeds
                       + facade, search/, preview, auth + auth-routes + session + account-sync,
                       site-theme + theme-mode, edge, seo, env, locale
  i18n/                en.ts, ar.ts (same keys, tested)
  content/fallback/    built-in content
  scripts/             the only client JS: site (account menu, language cookie, mode menu), theme,
                       facade, search-combobox, timeline, cards, confirm
scripts/               dev-vars, config check, secrets manifest, release/ (promote, smoke, rollback)
e2e/                   Playwright (render, routing, sign-in redirect, axe, screenshots)
```

## Develop

Node 22+.

```sh
npm ci
npm run dev          # astro dev on http://localhost:4321 (src/worker.ts in workerd, via the Cloudflare Vite plugin)
npm run preview      # build output in wrangler dev on :4321, the real Worker (writes .dev.vars on first run)
```

`npm run preview` creates `.dev.vars` (git-ignored) with a random `SESSION_SECRET` and local
overrides: `SITE_URL=http://localhost:4321`, QA auth with the QA client
(redirect `http://localhost:4321/auth/callback`), QA videos, and `CMS_PUBLIC_URL=http://localhost:8585`.
With no CMS running locally, every page renders from built-in content.

```sh
npm run lint
npm run typecheck    # astro check + the TypeScript release scripts
npm test             # Vitest unit tests
npm run check:config
npx playwright install chromium webkit
npm run e2e          # Playwright against local wrangler dev (starts it), or WWW_URL=https://www.qa.alummahnow.net
```

E2E writes full-page screenshots to `e2e-artifacts/{desktop,pixel-7,iphone}/{en,ar}-{page}.png`.
Set `E2E_EXPECT_TITLE` to also check that an item published in the CMS appears on www.
Against another env set `E2E_AUTH_URL` and `E2E_CLIENT_ID`.

## Release

- **CI** (`ci.yml`, every PR and push): lint, typecheck, unit, config check, build, dry-run bundles
  per env, Playwright against local `wrangler dev`, screenshots as an artifact.
- **QA** (`deploy-qa.yml`, every push to main): secrets check, `wrangler deploy --env qa`, smoke.
  Playwright against QA only by hand (`e2e` input): tests run against QA only on numbered releases
  (owner rule 2026-11-13), and the release's stage E2E is the gate.
- **Stage → production** (`release.yml`, from a release tag `vYYYY.MM.DD` on `main`; a manual run on
  `main` is stage only): resolve (valid tag on `main`?) → build once
  → stage (`scripts/release/promote.ts --env stage`: upload a version, 0 % traffic, smoke through
  `Cloudflare-Workers-Version-Overrides`, 100 %, smoke; then Playwright against stage) →
  production (environment `production`, tag-still-on-this-commit guard, the same promote with automatic
  rollback, smoke including apex → www, `release-result.json`, rollback dry run).
- **Deploy rules:** production is released only by CI, only from `main`, only from a `vYYYY.MM.DD`
  tag (`vYYYY.MM.DD.N` for a later release that day). Merging to `main` deploys QA only. No hand
  deploys to stage or production; if CI blocks, fix CI. Never move a tag: re-run its run or cut a new one.
- **Rollback** (`rollback.yml`, manual): previous or given version, then smoke. Locally:
  `npm run release:rollback -- --env production [--to <version-id>] [--dry-run]`.

## Favicons

`public/favicon.ico` and `public/icons/*` are the logo itself, cropped square and downscaled (no
edits): ICO 16/32/48, `favicon-16x16/32/48/96.png` (each its own downscale), QA/stage
`favicon-*.svg` with a corner dot, apple-touch 180, 192/512 PNGs and the manifest. Production links
the ICO and the sized PNGs and no SVG (a browser prefers an SVG and blurs it); QA and stage link the
dot SVG (`src/lib/favicon.ts`). Generated by AlUmmahNow `packages/app-icons`:

    pnpm --filter @al-ummah/app-icons build --app www --out ../AlUmmahNowUI/public/icons --base /icons/
    mv ../AlUmmahNowUI/public/icons/favicon.ico ../AlUmmahNowUI/public/favicon.ico
