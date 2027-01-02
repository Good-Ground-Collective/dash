import { describe, expect, it } from 'vitest';

import type {
  JiraAppInstall,
  JiraAppInstallCall,
} from '#src/jira-app/contracts/jira-app-install.ts';
import { JiraAppInstallRules } from '#src/jira-app/definitions/jira-app-install-rules/jira-app-install-rules.ts';

const rules = new JiraAppInstallRules({});
const start = Date.parse('2027-01-01T12:00:00Z');

class Given {
  /** `seconds` after the install. */
  static at(seconds: number): Date {
    return new Date(start + seconds * 1000);
  }

  static call(
    issued: number,
    expires: number | null,
    version = '1',
  ): JiraAppInstallCall {
    return {
      installationId: 'install',
      cloudId: 'cloud',
      site: 'example.atlassian.net',
      baseUrl: `https://example.atlassian.net/v${version}`,
      environment: 'PRODUCTION',
      appVersion: version,
      issuedAt: Given.at(issued),
      login:
        expires === null
          ? null
          : { sealed: `sealed-${expires}`, expiresAt: Given.at(expires) },
    };
  }

  static installed(expires: number | null = 3600): JiraAppInstall {
    return rules.afterCall(null, Given.call(0, expires));
  }

  static uninstalled(): JiraAppInstall | null {
    return rules.afterUninstall(Given.installed(), Given.at(100));
  }
}

describe('JiraAppInstallRules for a call', () => {
  it('keeps an install never seen, installed when the call was sent', () => {
    expect(Given.installed()).toMatchObject({
      installedAt: Given.at(0),
      lastCallAt: Given.at(0),
      loginExpiresAt: Given.at(3600),
      accountId: null,
      removedAt: null,
    });
  });

  it('takes the details of a later call and its later login', () => {
    const next = rules.afterCall(Given.installed(), Given.call(10, 7200, '2'));

    expect(next).toMatchObject({
      appVersion: '2',
      baseUrl: 'https://example.atlassian.net/v2',
      sealedLogin: 'sealed-7200',
      lastCallAt: Given.at(10),
      installedAt: Given.at(0),
    });
  });

  it('takes no detail of an earlier call, but takes its later login', () => {
    const stored = rules.afterCall(
      Given.installed(),
      Given.call(20, null, '2'),
    );

    const next = rules.afterCall(stored, Given.call(10, 7200, '1'));

    expect(next).toMatchObject({
      appVersion: '2',
      baseUrl: 'https://example.atlassian.net/v2',
      lastCallAt: Given.at(20),
      sealedLogin: 'sealed-7200',
    });
  });

  it.each([
    ['later than', 10],
    ['sent with', 0],
  ])(
    'takes the base address of a call %s the last one that brings no login',
    (_title, issued) => {
      const next = rules.afterCall(
        Given.installed(),
        Given.call(issued, null, '2'),
      );

      expect(next).toMatchObject({
        baseUrl: 'https://example.atlassian.net/v2',
        sealedLogin: 'sealed-3600',
      });
    },
  );

  it.each([
    ['an earlier', 1800],
    ['the same', 3600],
    ['no', null],
  ])('keeps the stored login over one with %s expiry', (_title, expires) => {
    const next = rules.afterCall(Given.installed(), Given.call(10, expires));

    expect(next.sealedLogin).toBe('sealed-3600');
  });
});

describe('JiraAppInstallRules for an uninstall', () => {
  it('removes the install and drops its login and expiry', () => {
    expect(Given.uninstalled()).toMatchObject({
      removedAt: Given.at(100),
      sealedLogin: null,
      loginExpiresAt: null,
    });
  });

  it('changes nothing when sent before the latest install', () => {
    const stored = Given.installed();

    expect(rules.afterUninstall(stored, Given.at(-1))).toBe(stored);
  });

  it('changes nothing for an install never seen', () => {
    expect(rules.afterUninstall(null, Given.at(0))).toBeNull();
  });

  it.each([
    ['sent within the pause', 160, 7200],
    ['with no login', 161, null],
  ])('stays removed after a call %s', (_title, issued, expires) => {
    const removed = Given.uninstalled();

    expect(rules.afterCall(removed, Given.call(issued, expires))).toBe(removed);
  });

  it('comes back, installed anew and keeping its account, on a later call with a login', () => {
    const removed = { ...Given.installed(), accountId: 'account' };
    const stored = rules.afterUninstall(removed, Given.at(100));

    const next = rules.afterCall(stored, Given.call(161, 7200));

    expect(next).toMatchObject({
      installedAt: Given.at(161),
      removedAt: null,
      sealedLogin: 'sealed-7200',
      accountId: 'account',
    });
  });
});

describe('JiraAppInstallRules for a refused login', () => {
  const refusal = { loginExpiresAt: Given.at(3600), at: Given.at(300) };

  it('removes the install once settled, and keeps the expiry', () => {
    expect(rules.afterRefusal(Given.installed(), refusal)).toMatchObject({
      removedAt: Given.at(300),
      sealedLogin: null,
      loginExpiresAt: Given.at(3600),
    });
  });

  it.each([
    ['within 5 minutes of the install', { ...refusal, at: Given.at(299) }],
    ['of another login', { ...refusal, loginExpiresAt: Given.at(1800) }],
    ['of a login that has expired', { ...refusal, at: Given.at(3600) }],
  ])('changes nothing for one %s', (_title, refused) => {
    const stored = Given.installed();

    expect(rules.afterRefusal(stored, refused)).toBe(stored);
  });

  it('is not undone by the same login', () => {
    const removed = rules.afterRefusal(Given.installed(), refusal);

    expect(rules.afterCall(removed, Given.call(600, 3600))).toBe(removed);
  });
});
