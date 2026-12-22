import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EnvironmentAppSiteAssociation } from '#lib/server/app-site-association/app-site-association.ts';

describe('EnvironmentAppSiteAssociation', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const expectNotFound = (raw: string | undefined): void => {
    const response = EnvironmentAppSiteAssociation.from(raw).respond();

    expect(response.status).toBe(404);
    expect(response.headers.get('cache-control')).toBe('no-store');
  };

  it('answers 404 when unset', () => {
    expectNotFound(undefined);
  });

  it('answers 404 when blank', () => {
    expectNotFound('  ');
  });

  it('answers 404 when every entry is malformed', () => {
    expectNotFound('nope, abc.studio.doublel.dash');
  });

  it('lists one App ID as cacheable JSON', async () => {
    const response = EnvironmentAppSiteAssociation.from(
      'ABCDE12345.studio.doublel.dash',
    ).respond();

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/json');
    expect(response.headers.get('cache-control')).toBe('public, max-age=3600');
    expect(await response.text()).toBe(
      '{"webcredentials":{"apps":["ABCDE12345.studio.doublel.dash"]}}',
    );
  });

  it('trims several App IDs and keeps their order', async () => {
    const response = EnvironmentAppSiteAssociation.from(
      ' ZZZZZ99999.studio.doublel.dash , ABCDE12345.studio.doublel.mac ',
    ).respond();

    expect(await response.text()).toBe(
      '{"webcredentials":{"apps":["ZZZZZ99999.studio.doublel.dash","ABCDE12345.studio.doublel.mac"]}}',
    );
  });

  it('drops malformed entries', async () => {
    const response = EnvironmentAppSiteAssociation.from(
      'bad,ABCDE12345.studio.doublel.dash,,short.app',
    ).respond();

    expect(await response.text()).toBe(
      '{"webcredentials":{"apps":["ABCDE12345.studio.doublel.dash"]}}',
    );
  });
});

describe('EnvironmentAppSiteAssociation warnings', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('warns naming rejected entries when valid and malformed are mixed', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    EnvironmentAppSiteAssociation.from('bad,ABCDE12345.studio.doublel.dash');

    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0]?.[0]).toContain('APPLE_APP_IDS');
    expect(warn.mock.calls[0]?.[0]).toContain('bad');
  });

  it('warns when every entry is malformed', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    EnvironmentAppSiteAssociation.from('nope');

    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0]?.[0]).toContain('nope');
  });

  it.each([undefined, '', '  ', 'ABCDE12345.studio.doublel.dash'])(
    'does not warn for %j',
    (raw) => {
      const warn = vi
        .spyOn(console, 'warn')
        .mockImplementation(() => undefined);

      EnvironmentAppSiteAssociation.from(raw);

      expect(warn).not.toHaveBeenCalled();
    },
  );
});
