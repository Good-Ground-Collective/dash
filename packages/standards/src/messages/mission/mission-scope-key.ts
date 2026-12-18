import { z } from 'zod';

import { Sha256Digest } from '#src/messages/mission/sha256-digest.js';
import { missionScopeKindSchema } from '#src/messages/mission/mission-status-writer.js';
import {
  missionIdLimit,
  missionRepositoryLength,
} from '#src/messages/mission/mission-vocabulary.js';

/** The one canonical key a mission's notes are filed under. `repository` is empty when unknown. */
export const missionScopeKeySchema = z.object({
  repository: z.string().max(missionRepositoryLength),
  kind: missionScopeKindSchema,
  id: z.string().min(1).max(missionIdLimit),
});

export type MissionScopeKeyValue = z.infer<typeof missionScopeKeySchema>;

type MissionScopePlace = { repository: string; id: string };

export type MissionScopeReference = {
  kind: MissionScopeKeyValue['kind'];
  id: string;
  repository?: string | undefined;
};

const ownerOrRepository = '[A-Za-z0-9_.-]+';
const githubIssueUrl = new RegExp(
  `^https?://github\\.com/(${ownerOrRepository})/(${ownerOrRepository})/issues/(\\d+)(?:[/?#]|$)`,
);
const githubProjectUrl = new RegExp(
  `^https?://github\\.com/(?:orgs|users)/(${ownerOrRepository})/projects/(\\d+)(?:[/?#]|$)`,
);
const jiraBrowseUrl = /^https?:\/\/[^/]+\/browse\/([^/?#]+)(?:[/?#]|$)/;
const qualifiedIssue = new RegExp(
  `^(${ownerOrRepository})/(${ownerOrRepository})#(\\d+)$`,
);
const qualifiedProject = new RegExp(`^(${ownerOrRepository})/projects/(\\d+)$`);
const bareNumber = /^\d+$/;

/**
 * Turns an epic or initiative reference into the key Mission Control, the hooks and the bench
 * daemon file notes under, so all of them find the same notes. An epic is filed under its
 * repository and issue number. An initiative is a GitHub Project, which belongs to an owner,
 * so its repository is the owner. Anything else, such as a Jira key, has no repository and is
 * upper-cased. Trimming and case changes touch ASCII only, and the patterns match the ASCII-lowercased id, so both languages agree. The Go twin, `MissionScopeKeyOf`, reads the same `fixtures/mission-scope-keys/cases.json`.
 */
export class MissionScopeKey {
  /** The key for a reference, or null when its id is empty. */
  static of(reference: MissionScopeReference): MissionScopeKeyValue | null {
    const id = MissionScopeKey.trim(reference.id);
    const repository = MissionScopeKey.lower(
      MissionScopeKey.trim(reference.repository ?? ''),
    );

    if (id === '') {
      return null;
    }

    const placed =
      reference.kind === 'epic'
        ? MissionScopeKey.placeEpic(id, repository)
        : MissionScopeKey.placeInitiative(id, repository);

    return { ...placed, kind: reference.kind };
  }

  /** The name the bench stores a mission's recall set under, without the `.json`: the kind and a hash of the key. */
  static name(key: MissionScopeKeyValue): string {
    const digest = Sha256Digest.hex(
      `${key.repository}\n${key.kind}\n${key.id}`,
    );

    return `${key.kind}-${digest}`;
  }

  private static placeEpic(id: string, repository: string): MissionScopePlace {
    const url = githubIssueUrl.exec(MissionScopeKey.lower(id));
    const qualified = qualifiedIssue.exec(id);

    if (url?.[1] !== undefined && url[2] !== undefined) {
      return {
        repository: MissionScopeKey.lower(`${url[1]}/${url[2]}`),
        id: url[3] ?? '',
      };
    }
    if (qualified?.[1] !== undefined && qualified[2] !== undefined) {
      return {
        repository: MissionScopeKey.lower(`${qualified[1]}/${qualified[2]}`),
        id: qualified[3] ?? '',
      };
    }
    if (bareNumber.test(id)) {
      return { repository, id };
    }

    return MissionScopeKey.placeTrackerKey(id);
  }

  private static placeInitiative(
    id: string,
    repository: string,
  ): MissionScopePlace {
    const lowered = MissionScopeKey.lower(id);
    const url = githubProjectUrl.exec(lowered);
    const project = qualifiedProject.exec(lowered);
    const qualified = qualifiedIssue.exec(id);

    if (url?.[1] !== undefined) {
      return { repository: MissionScopeKey.lower(url[1]), id: url[2] ?? '' };
    }
    if (project?.[1] !== undefined) {
      return {
        repository: MissionScopeKey.lower(project[1]),
        id: project[2] ?? '',
      };
    }
    if (qualified?.[1] !== undefined) {
      return {
        repository: MissionScopeKey.lower(qualified[1]),
        id: qualified[3] ?? '',
      };
    }
    if (bareNumber.test(id)) {
      return { repository: repository.split('/')[0] ?? '', id };
    }

    return MissionScopeKey.placeTrackerKey(id);
  }

  private static placeTrackerKey(id: string): MissionScopePlace {
    const browse = jiraBrowseUrl.exec(MissionScopeKey.lower(id));

    return { repository: '', id: MissionScopeKey.upper(browse?.[1] ?? id) };
  }

  private static trim(text: string): string {
    return text.replace(/^[ \t\n\r]+|[ \t\n\r]+$/g, '');
  }

  private static lower(text: string): string {
    return text.replace(/[A-Z]/g, (letter) => letter.toLowerCase());
  }

  private static upper(text: string): string {
    return text.replace(/[a-z]/g, (letter) => letter.toUpperCase());
  }
}
