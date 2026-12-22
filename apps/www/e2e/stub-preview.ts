/**
 * The home timeline and a curated page as the CMS preview API sends them (docs/CMS_PUBLIC_API.md
 * "Preview API"): the seeded home timeline (e2e/seed-feed.ts) with drafts in their places. The drafts
 * are only here, never in the seeded FEED, so e2e/preview.spec.ts can prove the site has none.
 */
import type { FeedItem } from '../src/lib/feed.ts';
import { compareItems, cursorOf, isOlder, parseCursor } from '../src/lib/feed.ts';
import { post, video } from '../tests/feed-fixture.ts';
import { SEED_NOW, seedItems } from './seed-feed.ts';

type Locale = 'en' | 'ar';
const PAGE = 20;
const at = (hoursAgo: number) => new Date(SEED_NOW - hoursAgo * 3_600_000).toISOString();

/** One draft per card layout (article, video, channel), the video with a very long title. */
export const DRAFT_TITLES = {
  en: {
    post: 'A draft announcement nobody has seen yet',
    video: 'Friday sermon: patience, gratitude and the rights of neighbours, a full recording with questions and answers from the community evening held after the prayer, part one of three',
    channel: 'A channel still in Drafts',
  },
  ar: {
    post: 'إعلان في المسودات لم يره أحد بعد',
    video: 'خطبة الجمعة: الصبر والشكر وحقوق الجار، التسجيل الكامل مع أسئلة الحضور وأجوبتها من أمسية المجتمع التي أُقيمت بعد الصلاة، الجزء الأول من ثلاثة أجزاء',
    channel: 'قناة ما زالت في المسودات',
  },
} as const;

function drafts(locale: Locale): FeedItem[] {
  const t = DRAFT_TITLES[locale];
  const snapshot = (title: string) => ({ title, thumbnail_url: null, channel_name: null, width: 1280, height: 720 });
  return [
    { ...post(700, at(0.5), { title: t.post, locale }), draft: true },
    { ...video(70, at(0.75)), video: { kind: 'video', ref_id: 'draft-video-1', title_override: null, snapshot: snapshot(t.video) }, draft: true },
    { ...video(71, at(2.5)), video: { kind: 'channel', ref_id: 'draft-channel-1', title_override: null, snapshot: { title: t.channel, thumbnail_url: null, channel_name: null, handle: 'drafts', latest: [] } }, draft: true },
  ];
}

export function homeTimeline(locale: Locale, before: string | null): { pinned: FeedItem[]; items: FeedItem[]; next: string | null } {
  const all = [...drafts(locale), ...seedItems(locale)];
  const cursor = parseCursor(before);
  const dated = all.filter((it) => !it.pinned && (!cursor || isOlder(it, cursor))).sort(compareItems);
  const items = dated.slice(0, PAGE);
  return { pinned: cursor ? [] : all.filter((it) => it.pinned), items, next: dated.length > PAGE ? cursorOf(items[items.length - 1]!) : null };
}

/** pages/5: a published curated page, two list pages, a draft on the first. */
export function curatedList(page: number) {
  const seed = seedItems('en').filter((it) => !it.pinned);
  const all = [drafts('en')[0]!, ...seed.slice(0, 25)];
  return { pinned: page === 1 ? seedItems('en').filter((it) => it.pinned) : [], items: all.slice((page - 1) * PAGE, page * PAGE), page_number: page, pages: 2, total: all.length };
}
