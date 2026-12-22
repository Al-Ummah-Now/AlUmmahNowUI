# CMS public read API — contract v1 (`/api/public/v1`)

Served by the CMS Worker (`al-ummah-now-cms[-qa|-stage]`). Consumed by www server-side through the
service binding `CMS` (`env.CMS.fetch("https://cms.internal/api/public/v1/...")`; the host is ignored
on a binding) or over HTTPS at `CMS_PUBLIC_URL`. Published rows only; a scheduled page or post (`publish_at`
still ahead) is not published yet and is absent everywhere (404, lists, alternates, sitemap) until its time,
then appears with `published_at` = the scheduled time. No field was added. JSON, UTF-8.
Headers: `Cache-Control: public, s-maxage=60, stale-while-revalidate=600`, plus `ETag`.
Errors: `{ "error": "not_found" | "bad_request", "message"?: string }` with 404 or 400.
`locale` is required where listed: `en` | `ar`; anything else → 400.

```ts
type Locale = 'en' | 'ar';

interface MediaRef {
  url: string; alt: string | null;
  width: number | null; height: number | null;   // as displayed (EXIF orientation applied) once the variant job has read the file
  variants: MediaVariants | null;                 // added in CMS-10 (additive); null until the original's width is known
}
// url is absolute: `${CMS_PUBLIC_URL}/api/public/v1/media/<path>`

// Resized copies (see "Image variants" below). Each string is a ready `srcset`:
// "<url>?w=320&f=avif 320w, <url>?w=640&f=avif 640w, …".
interface MediaVariants {
  widths: number[];                         // ascending: 320, 640, 960, 1280, 1600 below the original's width, plus its own width (≤ 1600)
  fallback_type: 'image/jpeg' | 'image/png'; // PNG originals fall back to PNG (transparency); all others to JPEG
  avif: string; webp: string; fallback: string;
}

interface NavItem { label: string; url: string }   // url: relative "/..." (www-relative, no locale prefix) or absolute https

interface SiteSettings {
  locale: Locale;
  site_title: string; tagline: string | null;
  hero_title: string | null; hero_body: string | null;
  social: { kind: string; url: string }[];
}

interface Alternate { locale: Locale; slug: string }

interface Page {
  slug: string; locale: Locale; title: string; summary: string | null;
  body: string;                 // markdown, HTML must be ignored by the renderer; may contain ::video[ID] lines
  images: MediaRef[];           // CMS-10 (additive): CMS media used as `![alt](url)` in body, once each, in order; match by URL path
  seo_title: string | null; seo_description: string | null;
  cover: MediaRef | null;
  published_at: string;         // ISO 8601
  updated_at: string;
  alternates: Alternate[];      // other locales of the same translation_key (published only)
  blocks: Block[];              // additive: the page as blocks (see "Blocks"); `body` stays for older readers
}

interface PostSummary {
  slug: string; locale: Locale; title: string; excerpt: string | null;
  cover: MediaRef | null; author_name: string | null; tags: string[];
  published_at: string; updated_at: string;
  kind: 'article' | 'cards';    // additive (see "Card posts")
  slide_count: number;          // card posts: served slides; 0 for articles
  first_slide: Slide | null;    // card posts: the face of the post in lists and grids
  slides?: Slide[];             // additive (CMS#58): card posts, the first ≤ 10 served slides; www shows them
                                // inline in lists and the timeline. Absent (older CMS/feed) → first_slide only.
}
interface Post extends PostSummary {
  body: string; seo_title: string | null; seo_description: string | null; alternates: Alternate[];
  images: MediaRef[];           // as Page.images (CMS-10, additive)
  slides: Slide[];              // card posts: every served slide, in order ([] for articles)
}

interface CuratedVideo {
  id: number;
  kind: 'video' | 'playlist' | 'channel';
  ref_id: string;               // videos-platform id
  title_override: string | null;
  snapshot: CuratedSnapshot | null;
  sort: number;
}

// Taken by the picker and refreshed by the CMS every 30 minutes (src/lib/snapshots.ts), so www can
// render a curated item without calling the videos API. Fields after channel_name are present only
// once a row has been refreshed (refreshed_at set). Rows the refresh finds no longer public are
// not served at all.
interface CuratedSnapshot {
  title: string; thumbnail_url: string | null; channel_name: string | null;
  refreshed_at?: string;          // ISO; thumbnail_url is a signed URL valid ≥ 6 h after this
  handle?: string | null;         // channels
  description?: string | null;
  titles?: { en?: string; ar?: string }; descriptions?: { en?: string; ar?: string };
  duration_seconds?: number | null; upload_date?: string | null; video_count?: number | null;
}
```

| GET | Query | Response |
|---|---|---|
| `/site` | `locale` | `{ settings: SiteSettings \| null, nav: { header: NavItem[], footer: NavItem[] } }` |
| `/lists/:slug` | `locale`, `page` (1-based) | `{ page: { slug, locale, title, summary, seo_title, seo_description, list_kind: 'curated' \| 'filter', list_filter, alternates: Alternate[] }, pinned: FeedItem[], items: FeedItem[], page_number, pages, total, limit }` (20 per page; `pinned` on a curated page's first page only) or 404 (no such list page, or a content page). AlUmmahNowCMS docs/specs/WWW-PAGES.md |
| `/pages/:slug` | `locale` | `Page` (with `list_kind`: `curated` \| `filter` \| null) or 404 |
| `/posts` | `locale`, `page` (1-based, default 1), `limit` (1–20, default 10) | `{ items: PostSummary[], page: number, limit: number, total: number }` newest first |
| `/posts/:slug` | `locale` | `Post` or 404 |
| `/cards` | `locale`, `tag` (optional), `page` (1-based, default 1), `limit` (1–24, default 12) | `{ items: PostSummary[], page: number, limit: number, total: number, tags: string[] }` card posts only, newest first; `tags` = every tag on this locale's live card posts (for the filter) |
| `/sitemap` | — | `{ items: { type: 'page' \| 'post', locale: Locale, slug: string, updated_at: string, translation_key?, ref_post_id?, ref_channel_id? }[], scholars?: { slug, updated_at, primary_channel_id? }[] }` (pages with show_in_sitemap only). `ref_*` and `primary_channel_id` are read when present (additive, AlUmmahNow#1215): www leaves out scholar pages and post references whose channel has a live scholar site. Without them every URL stays listed. The scholar answer (`/scholars/:slug`) may carry `primary_channel_id` too; without it www uses `channel_ids[0]` |
| `/media/*` | — | the R2 object, `Cache-Control: public, max-age=31536000, immutable` |
| `/media/*` | `w` (1–1600), `f` (`avif` \| `webp` \| `jpeg` \| `png`) | the variant: `Content-Type` of `f`, immutable cache, `X-Variant: hit`. Not made yet: the **original**, `Cache-Control: public, max-age=60, s-maxage=60`, `X-Variant: pending`, and the job is queued. Malformed `w`/`f` → 400 |

The page slug `home` is reserved (not used as a page route on www). An empty CMS returns empty
arrays and `settings: null`, never an error.

## Search

Two endpoints (CMS docs/PUBLIC_API.md "Search"); live posts only, Arabic-normalised on both sides,
ranked title prefix > word prefix > title substring > excerpt/tags/body, ties newest first.

- `GET /search/suggest?locale=&q=&limit=1..10` → `SearchHit[]`. Called **from the browser** by
  every search box (src/scripts/search-combobox.ts; CSP `connect-src` allows the CMS origin).
  Any failure (error, 404, 429, offline) means no suggestions; the form still submits.
- `GET /search?locale=&q=&page=&limit=1..20` → `{ items: SearchHit[], page, limit, total }`.
  Called server-side by `/{l}/search` over the binding, with the visitor's IP in `X-Client-IP`
  (the CMS limits search per IP). 429 → "try again in a minute"; failure → "not available".

```ts
interface SearchHit {
  id: number; type: 'article' | 'cards'; title: string; slug: string; locale: Locale;
  href: string;                 // www path, /{locale}/articles/{slug}/ (www drops anything else)
  thumbnailUrl: string | null;  // https only
  excerpt: string | null; publishedAt: string;
}
```

## Blocks

A page is an ordered list of blocks. Every block has a stable `id` (`[a-z0-9-]`, unique in the page)
and a `type`. Text is in the page's own language (one row per locale; a translation starts as a copy).
References are resolved when the page is read: a block that is incomplete in the editor, or whose
images/posts/videos are all gone or no longer public, is **left out**, so www never renders an empty
frame. A page saved before blocks existed is served as `[{ id: "body", type: "markdown", text: body }]`.

The schema is the shared page-builder module (wiki AUN-CMS-PAGE-BUILDER), vendored from the
monorepo by `scripts/sync-page-blocks.ts` into `packages/render/src/page-blocks/` (`ServedBlock` in
`page-blocks.generated.ts`, checked by `npm run check:page-blocks`). In short:

```ts
type Block = { id: string; type: BlockType; appearance: BlockStyle } & (
  | { type: 'hero'; eyebrow; title; subtitle; background: 'gradient' | 'image' | 'plain'; image: MediaRef | null; height: 's' | 'm' | 'l'; buttons: { label; url; variant }[] }
  | { type: 'markdown'; text: string }                           // same markdown rules as body
  | { type: 'image'; image: MediaRef; caption: string | null; size: 'content' | 'wide' }
  | { type: 'gallery'; columns: 2 | 3 | 4; items: { image: MediaRef; caption: string | null }[] }
  | { type: 'layout'; columns: 2 | 3; items: { image; heading; text; label; url }[] }   // 2 or 3 columns
  | { type: 'columns'; text: string; image: MediaRef | null; caption: string | null; image_side: 'start' | 'end' }
  | { type: 'cardgrid'; heading; intro; columns: 2 | 3 | 4; items: { image; title; text; label; url }[] }
  | { type: 'cta'; heading: string | null; text: string | null; label: string; url: string; tone: 'primary' | 'quiet' }
  | { type: 'quote'; variant: 'quote' | 'callout'; text: string; cite: string | null }
  | { type: 'faq'; heading: string | null; items: { q: string; a: string }[] }
  | { type: 'stats'; heading: string | null; variant: 'stats' | 'features'; items: { value; label; text; icon }[] }
  | { type: 'posts'; heading: string | null; mode: 'latest' | 'tag' | 'picked'; items: PostSummary[] }
  | { type: 'cards'; heading: string | null; tag: string | null; page_size: number; filter: boolean }
      // a grid of card posts: www reads GET /cards?locale&tag&page&limit=page_size; filter = show the tag filter
  | { type: 'videos'; heading: string | null; items: { kind; ref_id; title_override; snapshot: CuratedSnapshot | null }[] }
  | { type: 'video'; kind: 'video' | 'playlist'; ref_id: string; caption: string | null; snapshot: CuratedSnapshot | null }
  | { type: 'divider'; style_kind: 'line' | 'space'; style: 'line' | 'space'; size: 's' | 'm' | 'l' }   // style: v1 name
  | { type: 'contact'; heading; text; label; href }
);
interface BlockStyle { align: 'start' | 'center'; width: 'content' | 'wide' | 'full'; tone: 'none' | 'soft' | 'raised' | 'accent' | 'night'; space: 's' | 'm' | 'l' }
```

- Links (`url`) are `"/..."` (www-relative, no locale prefix) or `https://`. `start`/`end` are logical
  (the image is on the right in Arabic when `image_side = start`).
- `appearance` holds theme-safe choices only (no colours, no CSS); a page saved before it existed reads
  the type's default. Every tone is drawn from the active Fanous theme, light and dark.

- `image.alt` is the block's own description when set, else the library's; `null` = decorative.
- `posts`: `latest` and `tag` list live posts of the page's locale (at most 12); `picked` keeps the
  editor's order, follows a picked post to its translation in the page's locale, and drops posts that
  aren't live. Items may be card posts (`kind: 'cards'`).
- `videos`/`video` snapshots are taken when picked and refreshed by the CMS (every 2 h, with retry and
  backoff); an item no longer public is left out. Same `CuratedSnapshot` as curated videos.
- New block types may be added; www must skip a `type` it doesn't know.

## Card posts

A post with `kind: 'cards'` is a sequence of slides read one at a time: an image with text on it.

```ts
interface Slide {
  id: string;
  image: MediaRef;                // alt: the slide's description, else the library's
  heading: string | null;         // ≤ 140 chars, drawn on the image
  body: string | null;            // ≤ 400 chars, plain text, drawn on the image
  position: 'top' | 'middle' | 'bottom';   // where the text sits on the image
}
```

Slides without an image are not served. `slide_count`, `first_slide` and `slides` count only served slides.
In a list (Articles, a posts block, the home timeline), www renders the CardViewer `inline` from the
summary's `slides`. When `slide_count` is larger, the strip ends with "See all N cards", which links to the post.
For SEO, www uses the first slide's image as `og:image` and, when the post has no excerpt, its
heading/body as the description.

### How www renders them

- `src/lib/blocks.ts` resolves blocks once on the server (markdown with video facades, the video
  facade, shelves, the `/cards` page for `?tag=` and `?page=`), then renders them with the shared
  renderer (`renderPageBlocks`, the same one the CMS editor's live preview uses), plugging in www's
  responsive pictures, markdown and link rules. The card grid, video shelves and post lists are www's
  components in the renderer's slots (`packages/render/src/page-blocks/slots.ts`);
  `src/components/Blocks.astro` fills them in. The blocks lay themselves out with the shared
  `page-blocks.generated.css`. A page whose first block is a hero shows no page header: the hero is its
  h1. Unknown types are skipped.
- The scholar sites render Studio site blocks with the same renderer (`apps/sites/src/components/SiteBlocks.astro`).
- Card posts: `src/components/CardViewer.astro` renders every slide (real text, one shown), with
  Next/Back and dots as links to `?slide=N` (works without JS); `src/scripts/cards.ts` adds instant
  moves, arrow keys in the reading direction (Arabic: ← is next), swipe, `#N`, neighbour preloading
  and the enlarged view (a modal dialog; closing returns to the slide reached).
- The edge cache keys `?slide=` (1–999) and `?tag=` (≤ 60 chars) alongside `?page=`.

## Image variants (CMS-10)

Originals are stored and served exactly as uploaded (never overwritten, CMS-1). Resized copies are
derived from them by a **queued job** and kept in R2 under `_variants/v1/<path>/<width>.<ext>`:
AVIF, WebP and a fallback (JPEG, or PNG for PNG originals) at each of `MediaVariants.widths`. No
image is ever resized inside a request.

- **Where it runs:** the CMS Worker's own queue consumer (`al-ummah-now-cms-variants[-stage|-qa]`,
  DLQ `al-ummah-now-cms-variants-dlq[-stage|-qa]`), with Squoosh's codecs compiled to WASM
  (mozjpeg, libwebp, libavif via `@jsquash/*`) and PNG/resizing in JS. Cloudflare Image
  Transformations (`/cdn-cgi/image/`, `cf.image`) are **not enabled** on the zone (Free plan)
  and Cloudflare Images is a separate paid product, so neither is used.
- **When:** right after an upload; on the first request for a variant that does not exist; and by
  the 30-minute cron, which also backfills older media, resends lost jobs and removes the
  variants of deleted originals. Deleting an original deletes its variants at once.
- **Retries / failures:** a failing job is retried with exponential backoff (30 s → 30 min, 5
  attempts); then, or at once for a permanent reason (too large: over 16 MP, 8 MP for AVIF;
  undecodable), the original is flagged to staff: the Library card says "Sizes not made" with
  the reason and a Retry, and the Overview shows how many failed. Such originals keep being
  served as uploaded.
- **For www:** use `variants` in a `<picture>`: `<source type="image/avif" srcset=avif>`,
  `<source type="image/webp" srcset=webp>`, `<img srcset=fallback src=url width height>`, with a
  `sizes` that matches the layout. Until a variant is made its URL returns the original (correct,
  just larger) with a 60-second cache, so pages never break while jobs run.

## Preview API (not public) — `/api/preview/v1`

Draft preview on www (issue #9). **Not** part of the public API above: `/api/public/v1` still serves
published rows only, with or without a token, and never a draft of the home timeline or of a list. www
calls this server-side through the same service binding, never from a browser (no CORS headers).

| GET | Header | Response |
|---|---|---|
| `/api/preview/v1/:kind/:id` (`kind`: `pages` \| `posts`) | `Authorization: Bearer <token>` | `PreviewResponse`; 401 `{ error: 'invalid_token' \| 'expired_token' }`; 404 `{ error: 'not_found' }` (row deleted) |
| `/api/preview/v1/pages/:id?page` | the same | the same, with `list` when the page is a curated list; `page` as in "List pages" |
| `/api/preview/v1/home/:locale?before` (`en` \| `ar`) | the same | `HomePreviewResponse`; 401 as above; 400 for a bad cursor |

```ts
interface PreviewResponse {
  kind: 'page' | 'post';
  id: number;
  status: 'draft' | 'scheduled' | 'published';   // scheduled: published with publish_at still ahead
  expires_at: string;            // ISO, when the token stops working
  edit_url: string;              // the row in the CMS editor
  content: Page | Post;          // exactly the public shapes above; alternates are published rows only;
                                 // published_at falls back to created_at for a never-published draft
  list?: { pinned: PreviewItem[]; items: PreviewItem[]; page_number: number; pages: number; total: number };
                                 // curated pages only: the list with its drafts in their places
}

interface HomePreviewResponse {
  kind: 'home';
  locale: Locale;
  expires_at: string;
  edit_url: string;              // the Timeline screen, in this language
  timeline: { pinned: PreviewItem[]; items: PreviewItem[]; next: string | null };
                                 // as GET /timeline (20 items; pinned on the first page only), drafts in their places
}
type PreviewItem = TimelineItem & { draft?: true };   // draft: not on the site; absent on published items
```

A draft whose post is not live yet (scheduled, unpublished) or whose video is not public is left out:
publishing it would not show it either.

Every response: `Cache-Control: private, no-store`, `X-Robots-Tag: noindex, nofollow`,
`Referrer-Policy: no-referrer`.

**Tokens** (`src/lib/preview.ts`): `v1.<base64url(payload)>.<base64url(HMAC-SHA256)>`, payload
`{ k: 'pages' | 'posts', id, iat, exp }` or `{ k: 'home', id: 'en' | 'ar', iat, exp }` (seconds), valid
30 minutes, bound to one target (a token for another row, kind or language is `invalid_token`). Minted
only by `GET /preview/:kind/:id` and `GET /preview/home/:locale` on the CMS, behind the staff session gate
(home: admins and editors; writers only for their own posts), which answers
`303 → {WWW_URL}/preview?token=…`. The HMAC key is derived from `BKND_JWT_SECRET`
(`HMAC-SHA256(BKND_JWT_SECRET, "al-ummah-now/cms/preview-token/v1")`): no extra secret, and a preview
signature can never stand in for a session one. Rotating `BKND_JWT_SECRET` ends open preview links.
www reads `k`/`id`/`exp` from the payload only to name its cookie; the CMS checks the signature on
every render, so a token can't be stretched or moved to another row. A www without the home preview
answers a home token with its "This preview link doesn't work" page.

## Home timeline feed (Workers KV)

The CMS publishes the home timeline to the KV namespace bound as `FEED` in both Workers
(`al-ummah-now-www-feed`, `-stage`, `-qa`); the CMS is the only writer. Contract:
AlUmmahNowCMS `src/lib/feed/model.ts`; www's reader `src/lib/feed.ts` must stay in step.

| Key | Value |
|---|---|
| `feed:{l}:head` | `{ v: 1, locale, build, built_at, page_size, pinned: FeedItem[], items: FeedItem[] (newest 40), more, total, weeks: { week, build, oldest, older }[], years: { year, key, count, oldest }[] }`. The pointer and the first page; the only key rewritten in place, written last in every build. |
| `feed:{l}:w:{isoWeek}:{build}` | `{ v, week, build, items: FeedItem[] (newest first), older: { week, build } \| null }`. A superseded version is overwritten once with `{ v, week, moved: <build> }` or `{ v, week, gone: true }`, then deleted after 7 days. |
| `feed:{l}:y:{isoYear}:{build}` | `{ v, year, weeks: { week, key, count, newest, oldest }[] }` (the fallback index). |

`FeedItem = { key: "p<id>" \| "v<id>", type: "post" \| "video", date, pinned, post?: PostSummary & { videos: { kind, ref_id, snapshot }[] }, video?: { kind, ref_id, snapshot, title_override } }`.
Order: date desc, then `v` before `p`, then id desc. Cursor (`?before=`):
`<ms>-<key>` optionally followed by `.<isoWeek>.<build>` (the week to read next); regex
`^(\d{1,15})-([pv]\d{1,12})(?:\.(\d{4}-W\d{2})\.([a-z0-9]{1,32}))?$`. Weeks are ISO weeks in UTC
(storage only; www labels days in the reader's zone). Reads: head with `cacheTtl` 30 s, week and
year keys 60 s (a tombstone overwrites a key once).
