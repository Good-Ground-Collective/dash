import { describe, expect, it } from 'vitest';
import { EnvironmentAppSiteAssociation } from '#lib/server/app-site-association/app-site-association.ts';

describe('EnvironmentAppSiteAssociation', () => {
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
