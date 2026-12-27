import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';

import { ConnectPaths } from '#src/connections/services/connect-paths/connect-paths.ts';

describe('ConnectPaths', () => {
  it('builds the routes, callback and default return path for a provider', () => {
    const paths = new ConnectPaths({
      provider: 'github',
      baseUrl: 'https://api.example.com/',
    });

    expect({ ...paths }).toEqual({
      provider: 'github',
      prefix: '/integrations/github',
      callbackUrl: 'https://api.example.com/integrations/github/callback',
      defaultReturnTo: '/setup/github',
    });
  });

  it('keeps a proxy path prefix in the callback the provider is sent back to', () => {
    const paths = new ConnectPaths({
      provider: 'github',
      baseUrl: 'https://dash.doublel.studio/mc',
    });

    expect(paths.callbackUrl).toBe(
      'https://dash.doublel.studio/mc/integrations/github/callback',
    );
  });

  it('places a site webhook beside the callback, keeping the proxy path prefix', () => {
    const paths = new ConnectPaths({
      provider: 'jira',
      baseUrl: 'https://dash.doublel.studio/mc',
    });

    expect(paths.siteWebhookUrl('hook-1')).toBe(
      'https://dash.doublel.studio/mc/integrations/jira/webhooks/hook-1',
    );
  });

  it.each([
    { provider: 'github', baseUrl: 'not a url' },
    { provider: 'github', baseUrl: 'ftp://api.example.com' },
    { provider: 'Git Hub', baseUrl: 'https://api.example.com' },
  ])('rejects $provider at $baseUrl', (props) => {
    expect(() => new ConnectPaths(props)).toThrow(ZodError);
  });
});
