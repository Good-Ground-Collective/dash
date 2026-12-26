import { z } from 'zod';

import type { MissionStatusLookup } from '#src/missions/contracts/mission-status-record.ts';

/** What identifies an objective's mission snapshots, without the workspace that keeps them. */
export type ObjectiveMissionMatch = Omit<MissionStatusLookup, 'workspaceId'>;

const githubPaths = {
  epic: /^\/(?<owner>[^/]+)\/(?<name>[^/]+)\/issues\/(?<number>\d+)\/?$/u,
  initiative:
    /^\/(?:orgs|users)\/(?<login>[^/]+)\/projects\/(?<number>\d+)(?:\/.*)?$/u,
};
const jiraBrowsePath = /^\/browse\/(?<key>[A-Za-z][A-Za-z0-9_]*-\d+)\/?$/u;

const urlGroupsSchema = (props: { host: string | null; path: RegExp }) =>
  z
    .url()
    .transform((value) => URL.parse(value))
    .pipe(
      z
        .custom<URL>((url) => url instanceof URL)
        .refine((url) => props.host === null || url.hostname === props.host)
        .transform((url) => props.path.exec(url.pathname)?.groups)
        .pipe(z.record(z.string(), z.string())),
    );

const matchSchemas = {
  github: {
    epic: urlGroupsSchema({
      host: 'github.com',
      path: githubPaths.epic,
    }).transform((groups): ObjectiveMissionMatch => ({
      scopeKind: 'epic',
      scopeId: groups['number'] ?? '',
      repository: `${groups['owner']}/${groups['name']}`,
    })),
    initiative: urlGroupsSchema({
      host: 'github.com',
      path: githubPaths.initiative,
    }).transform((groups): ObjectiveMissionMatch => ({
      scopeKind: 'initiative',
      scopeId: groups['number'] ?? '',
      owner: groups['login'] ?? '',
    })),
  },
  jira: {
    epic: urlGroupsSchema({ host: null, path: jiraBrowsePath }).transform(
      (groups): ObjectiveMissionMatch => ({
        scopeKind: 'epic',
        scopeId: groups['key'] ?? '',
      }),
    ),
    initiative: urlGroupsSchema({ host: null, path: jiraBrowsePath }).transform(
      (groups): ObjectiveMissionMatch => ({
        scopeKind: 'initiative',
        scopeId: groups['key'] ?? '',
      }),
    ),
  },
} as const;

/**
 * Which flight-rules scope an objective is, read from its URL, the only key it shares with the
 * snapshots Mission Control keeps: objectives hold tracker node ids, never an issue number,
 * Project number or Jira key.
 */
export class ObjectiveMissionScope {
  /** The scope of a GitHub issue epic, a GitHub Project initiative, or a Jira epic or idea, or `null` for any other provider or a URL of another shape. */
  static of(props: {
    provider: string;
    level: 'initiative' | 'epic';
    url: string;
  }): ObjectiveMissionMatch | null {
    const forProvider =
      props.provider === 'github' || props.provider === 'jira'
        ? matchSchemas[props.provider]
        : undefined;
    const parsed = forProvider?.[props.level].safeParse(props.url);
    return parsed?.success === true ? parsed.data : null;
  }
}
