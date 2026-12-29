/** Text the channel wrote keeps its own direction: an English title or description on an Arabic page ends with its full stop. */
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { expect, it } from 'vitest';
import VideoGrid from '../src/components/VideoGrid.astro';

it('a video title in a grid takes the direction of its own text', async () => {
  const container = await AstroContainer.create();
  const videos = [{ id: 'v1', channelId: 'c1', title: 'Second video.', titles: {}, description: null, descriptions: {}, thumbnailUrl: null, durationSeconds: null, publishedAt: null }] as never;
  const html = await container.renderToString(VideoGrid, { props: { videos, siteChannelId: 'c1', locale: 'ar', testId: 'grid' } });
  expect(html).toMatch(/<span class="video-title" dir="auto"[^>]*>Second video\.<\/span>/);
});
