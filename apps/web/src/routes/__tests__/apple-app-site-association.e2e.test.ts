import { expect, test } from '@playwright/test';

test('serves the app site association without a redirect', async ({
  request,
}) => {
  const response = await request.get(
    '/.well-known/apple-app-site-association',
    {
      maxRedirects: 0,
    },
  );

  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toBe('application/json');
  expect(response.headers()['cache-control']).toBe('public, max-age=3600');
  expect(await response.text()).toBe(
    '{"webcredentials":{"apps":["ABCDE12345.studio.doublel.dash"]}}',
  );
});
