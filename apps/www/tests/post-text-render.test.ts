/** A scholar post's text on its page: `community` comes as it is stored, `v2` as plain text. Both show what was typed. */
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { beforeAll, describe, expect, it } from 'vitest';
import PostArticle from '../src/components/PostArticle.astro';
import { paragraphs, plainText } from '../../../packages/render/src/posts/post-kinds';

let container: AstroContainer;
beforeAll(async () => {
  container = await AstroContainer.create();
});

/** Rendered HTML without the source positions Astro adds in development. */
const clean = (html: string) => html.replace(/ data-astro-source-(?:file|loc)="[^"]*"/g, '');
const typed = 'Is 2 < 3 & 4 > 1? &amp; <b>so</b>';
const stored = 'Is 2 &lt; 3 &amp; 4 &gt; 1? &amp;amp; &lt;b&gt;so&lt;/b&gt;';
/** Rendered HTML of the typed text: the same as what is stored, as both are escaped once. */
const shown = stored;
const choices = (text: string) => ({ question: text, options: [{ id: 'a', text }] });
const render = async (kind: string, more: object) => clean(await container.renderToString(PostArticle, {
  props: {
    post: {
      id: 'p', slug: 'p', kind, locale: 'en', title: 'A post', excerpt: null, cover: null, author: null, author_name: null,
      published_at: '2026-11-15T10:00:00Z', ref: null, tags: [], ...more,
    } as never,
    html: '', locale: 'en', cmsOrigin: 'https://cms.example', pathname: '/en/articles/p/', videosWebUrl: 'https://videos.example',
  },
}));

describe('the text of a scholar post is shown as typed', () => {
  it.each(['text', 'image', 'video', 'gif', 'link', 'poll', 'quiz'] as const)('%s', async (kind) => {
    const asked = kind === 'poll' || kind === 'quiz';
    const pages = [
      await render(kind, { community: { id: 'p', type: kind, content: stored, ...(asked ? { [kind]: choices(stored) } : {}) } }),
      await render(kind, { community: null, v2: { text: typed, images: [], poll: null, quiz: null, link: null, gif: null, video_id: null, ...(asked ? { [kind]: choices(typed) } : {}) } }),
    ];
    for (const html of pages) {
      expect(html).toContain(`<p dir="auto">${shown}</p>`);
      if (asked) {
        expect(html).toContain(`<p class="post-kind-question" dir="auto">${shown}</p>`);
        expect(html).toContain(`<bdi>${shown}</bdi>`);
      }
    }
  });

  it('a designed card', async () => {
    const html = await render('cards', { slides: [], community: { id: 'p', type: 'cards', content: stored, designedCard: {} } });
    expect(html).toContain(`<figcaption>${shown}</figcaption>`);
  });

  it('splits plain text without changing it, and turns stored text back once', () => {
    expect(paragraphs(`${typed}\n\n  two  words \n\n\n`)).toEqual([typed, 'two words']);
    expect(plainText(stored)).toBe(typed);
  });
});
