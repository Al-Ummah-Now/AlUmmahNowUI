/**
 * Seeds the local FEED KV (wrangler dev's local persistence) with a home timeline laid out exactly
 * as the CMS feed job writes it (tests/feed-fixture.ts), for the local E2E run. Never touches a
 * remote namespace (`--local`).
 *
 *   node --experimental-strip-types --no-warnings e2e/seed-feed.ts
 *
 * Content (both locales): a pinned post, a video entry, a Short entry, a channel entry, a post with two body videos, a card post,
 * and 50 dated posts back to last year, so "Load more" walks past the head into the week buckets.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FeedItem } from '../src/lib/feed.ts';
import { layoutFeed, post, video } from '../tests/feed-fixture.ts';
// Arabic seed text writes its numbers in Eastern Arabic (Hindi) numerals ٠–٩, as an Arabic editor would
import { formatNumber } from '../../../packages/render/src/format.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/**
 * The seed's "now": the most recent 06:30 UTC, never the wall clock. The timeline groups items by UTC
 * day, so offsets from the real time put the seeded posts into different day groups at different
 * hours, and the JS-placed garlands then hang a lantern over a post at some hours (2026-11-14, 07:00
 * UTC: "@900px lantern at 233,602: 79% drawn", iphone ar). A fixed time of day keeps the grouping, and
 * so the layout, the same on every run; 06:30 is a layout the street checks pass on. Always in the
 * past, so the newest item is from today or yesterday.
 */
export const SEED_NOW = seedAnchor(Date.now());
export function seedAnchor(now: number, timeOfDay = 6.5 * HOUR): number {
  return Math.floor((now - timeOfDay) / DAY) * DAY + timeOfDay;
}
const at = (hoursAgo: number) => new Date(SEED_NOW - hoursAgo * HOUR).toISOString();

const ORDINALS = { en: ['one', 'two', 'three', 'four', 'five'], ar: ['الأولى', 'الثانية', 'الثالثة', 'الرابعة', 'الخامسة'] };
const IMAGES = ['/brand/og-default.jpg', '/brand/alummah-now-bg.png', '/brand/alummah-now-bg-2.png', '/brand/alummah-now-bg-3.png', '/brand/og-default.jpg'];
/** The card post's five slides (the feed carries up to 10 per card post). */
const kahf = (ar: boolean) =>
  ORDINALS[ar ? 'ar' : 'en'].map((n, i) => ({
    id: `k${i + 1}`,
    image: { url: IMAGES[i]!, alt: '', width: 1200, height: 630 },
    heading: ar ? `الفائدة ${n}` : `Lesson ${n}`,
    body: i === 0 ? (ar ? 'الصبر مفتاح الفرج.' : 'Patience opens the way.') : null,
    position: (['bottom', 'top', 'middle', 'bottom', 'bottom'] as const)[i]!,
  }));

/** A scholar's post as the CMS feed carries it: `author` (slug, name, avatar) and the same name in `author_name`. */
export const SEED_SCHOLAR_SLUG = 'seed-scholar';
const scholar = (ar: boolean) => {
  const name = ar ? 'الشيخ يوسف رحمن' : 'Shaykh Yusuf Rahman';
  return { author_name: name, author: { slug: SEED_SCHOLAR_SLUG, name, avatar: null } };
};

export function seedItems(locale: 'en' | 'ar'): FeedItem[] {
  const ar = locale === 'ar';
  const items: FeedItem[] = [
    post(900, at(400), { title: ar ? 'مرحبًا بكم في الأمة الآن' : 'Welcome to Al Ummah Now', excerpt: ar ? 'ما الذي ستجده هنا.' : 'What you will find here.', author_name: ar ? 'فريق التحرير' : 'The editors', locale }, true),
    // As production stores it (CMS FEED_FORMAT 3): the video's plain channel name is English, the
    // channel's names per language and the video's size travel in the snapshot
    {
      ...video(10, at(1)),
      video: {
        kind: 'video',
        ref_id: 'feed-video-1',
        title_override: ar ? 'درس الأسبوع' : 'Lesson of the week',
        snapshot: { title: 'Lesson', thumbnail_url: null, channel_name: 'Knowledge channel', channel_names: { en: 'Knowledge channel', ar: 'قناة العلم' }, width: 1280, height: 720 },
      },
    },
    // A Short entry (vertical, under 3 minutes): its own post; a click opens the Shorts viewer
    {
      ...video(12, at(1.5)),
      video: {
        kind: 'video',
        ref_id: 'feed-short-1',
        title_override: ar ? 'دقيقة مع آية' : 'A minute with an ayah',
        snapshot: { title: 'A minute with an ayah', thumbnail_url: null, channel_name: 'Knowledge channel', channel_names: { en: 'Knowledge channel', ar: 'قناة العلم' }, width: 720, height: 1280, duration_seconds: 48 },
      },
    },
    // A channel entry (docs/specs/WWW-PAGES.md D7): name, @handle and its three latest videos
    {
      ...video(11, at(2)),
      video: {
        kind: 'channel',
        ref_id: 'feed-channel-1',
        title_override: null,
        snapshot: {
          title: ar ? 'قناة العلم' : 'Knowledge channel',
          thumbnail_url: null,
          channel_name: null,
          handle: 'knowledge',
          latest: [1, 2, 3].map((n) => ({ id: `feed-latest-${n}`, title: ar ? `الدرس ${formatNumber(n, 'ar')}` : `Lesson ${n}`, thumbnail_url: null, duration_seconds: 600 + n * 65 })),
        },
      },
    },
    post(20, at(3), {
      title: ar ? 'محاضرتان جديدتان' : 'Two new lectures',
      excerpt: ar ? 'شاهدهما هنا مباشرة.' : 'Watch both right here.',
      locale,
      videos: [
        // a vertical Short and a square video: the frame takes each one's shape
        { kind: 'video', ref_id: 'body-video-1', snapshot: { title: ar ? 'المحاضرة الأولى' : 'First lecture', thumbnail_url: null, channel_name: null, width: 720, height: 1256 } },
        { kind: 'video', ref_id: 'body-video-2', snapshot: null },
        { kind: 'video', ref_id: 'body-video-3', snapshot: { title: ar ? 'مقطع مربع' : 'Square clip', thumbnail_url: null, channel_name: null, width: 1080, height: 1080 } },
      ],
    }),
    post(30, at(26), {
      title: ar ? 'خمس فوائد من سورة الكهف' : 'Five lessons from Surat al-Kahf',
      excerpt: ar ? 'بطاقات قصيرة للقراءة.' : 'Short cards to read.',
      locale,
      kind: 'cards',
      // A scholar's card post: the byline over the cards links to their page (UI#42)
      ...scholar(ar),
      slide_count: 5,
      first_slide: kahf(ar)[0],
      slides: kahf(ar),
    }),
  ];
  for (let i = 0; i < 50; i++) {
    // The first one is a scholar's post: its byline links to their page (UI#42)
    const by = i === 0 ? scholar(ar) : { author_name: ar ? 'فريق التحرير' : 'The editors' };
    items.push(post(100 + i, at(30 + i * 37), { title: ar ? `خبر رقم ${formatNumber(i + 1, 'ar')}` : `News item ${i + 1}`, excerpt: ar ? 'تحديث من الفريق.' : 'An update from the team.', ...by, locale }));
  }
  return items;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(new URL(import.meta.url)));
if (isMain) {
  const entries: { key: string; value: string }[] = [];
  for (const l of ['en', 'ar'] as const) for (const [key, value] of layoutFeed(l, seedItems(l), 'e2e', new Date(SEED_NOW).toISOString())) entries.push({ key, value });
  const file = join(mkdtempSync(join(tmpdir(), 'feed-seed-')), 'feed.json');
  writeFileSync(file, JSON.stringify(entries));
  const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
  execFileSync('npx', ['wrangler', 'kv', 'bulk', 'put', file, '--binding', 'FEED', '--local'], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, CI: 'true' } });
  process.stdout.write(`seeded ${entries.length} FEED keys (local)\n`);
}
