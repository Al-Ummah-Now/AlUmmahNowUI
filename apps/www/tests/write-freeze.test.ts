import { describe, expect, it } from 'vitest';
import { writeFreezeResponse } from '../../../packages/render/src/write-freeze';

describe('public-site write freeze', () => {
  const active = {get: async () => 'on'};
  const request = (path: string, method = 'GET') => new Request('https://example.test' + path, {
    method, headers: {'Accept-Language': 'ar'},
  });

  it('allows reads and blocks form submissions and the GET auth callbacks', async () => {
    expect(await writeFreezeResponse(request('/en/articles'), active)).toBeUndefined();
    for (const input of [request('/en/newsletter/confirm', 'POST'), request('/auth/callback'), request('/auth/logout')]) {
      const response = await writeFreezeResponse(input, active);
      expect(response?.status).toBe(503);
      expect(response?.headers.get('Retry-After')).toBe('120');
      expect(await response?.json()).toMatchObject({message: expect.stringContaining('صيانة')});
    }
  });

  it('reports the active flag without adding a write and reopens the write when off', async () => {
    expect(await (await writeFreezeResponse(request('/public/maintenance'), active))?.json()).toMatchObject({active: true});
    expect(await writeFreezeResponse(request('/auth/logout', 'POST'), {get: async () => 'off'})).toBeUndefined();
  });
});
