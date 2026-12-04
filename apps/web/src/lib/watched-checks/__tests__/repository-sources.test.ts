import { describe, expect, it } from 'vitest';
import { GuestFeed } from '#lib/watched-checks/__tests__/support/guest-feed.ts';
import { RepositorySources } from '#lib/watched-checks/repository-sources.ts';

describe('RepositorySources', () => {
  it('lists the repos read and the repo never read once each, by name', () => {
    expect(
      RepositorySources.of(GuestFeed.feed()).map(
        ({ fullName, branch, unreadable }) => [
          fullName,
          branch !== null,
          unreadable !== null,
        ],
      ),
    ).toEqual([
      ['acme-labs/api', true, false],
      ['quiet-harbor/gateway', true, false],
      ['quiet-harbor/ledger', false, true],
    ]);
  });
});

describe('RepositorySources partly readable repos', () => {
  it('keeps a repo whose checks were only partly readable in the list with its reason', () => {
    const feed = GuestFeed.feed();
    const [gateway] = feed.defaultBranches.filter(
      ({ repository }) => repository.fullName === 'quiet-harbor/gateway',
    );
    const sources = RepositorySources.of({
      ...feed,
      unreadableRepositories: feed.unreadableRepositories.map((entry) => ({
        ...entry,
        repository: gateway?.repository ?? entry.repository,
      })),
    });

    expect(sources).toHaveLength(2);
    expect(sources[1]).toMatchObject({
      fullName: 'quiet-harbor/gateway',
      unreadable: { reason: expect.stringContaining('refused') },
    });
    expect(sources[1]?.branch).not.toBeNull();
  });

  it('labels a connection as the App’s or a guest token’s, with its account', () => {
    const labels = GuestFeed.feed().connections.map((connection) =>
      RepositorySources.label(connection),
    );

    expect(labels).toEqual([
      { kind: 'owned', text: 'App · acme-labs' },
      { kind: 'guest', text: 'Guest · quiet-harbor' },
    ]);
  });

  it('offers a repo never read with no checks, and a repo read with its own', () => {
    const [api, , ledger] = RepositorySources.of(GuestFeed.feed());

    expect(ledger && RepositorySources.editable(ledger)).toMatchObject({
      unreadableReason: expect.stringContaining('refused'),
      branch: { checks: [] },
    });
    expect(api && RepositorySources.editable(api)).toMatchObject({
      unreadableReason: null,
      branch: { checks: [{ name: 'Deploy to Staging' }] },
    });
  });

  it('says “Checks not read” for a repo with no head and names the watched checks of one with', () => {
    const [, gateway, ledger] = RepositorySources.of(GuestFeed.feed());

    expect(ledger && RepositorySources.watching(ledger)).toBe(
      'Checks not read',
    );
    expect(gateway && RepositorySources.watching(gateway)).toBe(
      'Deploy to Staging',
    );
  });
});
