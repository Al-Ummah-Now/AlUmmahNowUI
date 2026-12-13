# alummahnow.dev: domain setup (owner steps)

The dev site deploys as Cloudflare Workers static assets with a **custom domain** per environment
(`wrangler.jsonc`):

| Environment | Host | Worker |
|---|---|---|
| production | `alummahnow.dev` | `al-ummah-now-dev` |
| stage | `stage.alummahnow.dev` | `al-ummah-now-dev-stage` |
| QA | `qa.alummahnow.dev` | `al-ummah-now-dev-qa` |

`wrangler deploy` creates each custom domain, its DNS record and its certificate. For that, the zone
must be on the Al Ummah Now Cloudflare account, and the release token must be allowed to work there.
Until then every deploy step **skips with a notice**; nothing fails. The CI job "Dev site zone check"
says on every PR which part is missing (`scripts/release/zone-check.ts`, read-only).

## 1. The zone on the account

Public DNS (checked 2026-11-14): `alummahnow.dev` already uses Cloudflare nameservers
(`jill.ns.cloudflare.com`, `miles.ns.cloudflare.com`), the same pair as `alummahnow.org`. That suggests
it is already a zone on this account. If the zone check says it isn't:

1. Cloudflare dashboard → **Add a domain** → `alummahnow.dev` → Free plan, on the Al Ummah Now account.
2. If Cloudflare shows other nameservers than the ones above, set them at the registrar.
3. Wait until the zone says **Active**.

## 2. The release token

The org secret `CLOUDFLARE_API_TOKEN` (the release token) needs these on the `alummahnow.dev` zone:

- **Zone → Zone: Read**
- **Zone → DNS: Edit** (custom domains add their own records)
- **Zone → Workers Routes: Edit**

Dashboard → My Profile → API Tokens → the release token → Edit → Zone Resources → include
`alummahnow.dev` (or "All zones from the account") with the three permissions. No new secret is needed.

## 3. www → apex (no owner steps)

| From | 301 to | Worker |
|---|---|---|
| `www.alummahnow.dev` | `https://alummahnow.dev` | `al-ummah-now-dev-www` |
| `www.stage.alummahnow.dev` | `https://stage.alummahnow.dev` | `al-ummah-now-dev-www-stage` |
| `www.qa.alummahnow.dev` | `https://qa.alummahnow.dev` | `al-ummah-now-dev-www-qa` |

A separate Worker, [`www-redirect/`](../www-redirect/worker.ts), answers every request with a 301 that
keeps the path and query and carries the site's security headers. It is separate so that the dev site
stays static assets only: a visit to the apex still runs no code.

- **DNS and certificates:** `wrangler deploy` creates both, as for the hosts above. Universal SSL covers
  one level below the apex, so it would not cover `www.qa` or `www.stage`; but a Worker custom domain
  gets its own certificate, multi-level subdomains included, with no paid certificate add-on
  ([Cloudflare docs](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/#certificates)).
  `www.qa.alummahnow.net` already works this way.
- **No Redirect Rule or `www` DNS record by hand:** an existing `www` CNAME record would make the deploy fail.
- **Deploys** with the dev site, in its own jobs: `deploy-qa.yml` → `dev-www`; `release.yml` →
  `dev-www-stage`, then `dev-www-production`. Same zone check, same token. The smoke
  (`npm run release:smoke:www -- --env …`) waits up to 12 minutes for a new host's DNS and certificate.

## After that

The next push to `main` deploys QA (`deploy-qa.yml` → job "Deploy dev site, smoke (QA)"). The next
release tag deploys stage and then production (`release.yml` → the `dev-*` jobs). The www
redirects deploy in the same runs. No other step.
