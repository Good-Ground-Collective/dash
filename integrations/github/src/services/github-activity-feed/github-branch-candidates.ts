import type { SearchedActivity } from '#src/services/github-activity-feed/github-activity-search.ts';
import type { ActiveRepository } from '#src/services/github-activity-feed/github-active-repositories.ts';

const maxActiveRepositories = 100;

export interface BranchCandidates {
  fullNames: string[];
  truncated: boolean;
}

/**
 * The repositories worth reading default branches and releases for: first those the viewer
 * watches and those whose default branch was failing at the last read, whatever their
 * activity, then those the viewer's searched work is in and those pushed to recently, most
 * recently active first. Only more than `maxActiveRepositories` of them drops any, and
 * then the last in that order.
 */
export class GithubBranchCandidates {
  static from(props: {
    searched: SearchedActivity;
    pushed: readonly ActiveRepository[];
    watched: readonly string[];
    failing: readonly string[];
  }): BranchCandidates {
    const { review, authored, assigned, merged } = props.searched;
    const activeAt = new Map<string, number>();
    const touch = (fullName: string, at: string) => {
      activeAt.set(
        fullName,
        Math.max(activeAt.get(fullName) ?? 0, new Date(at).getTime()),
      );
    };

    for (const node of [...review, ...authored, ...assigned, ...merged]) {
      if (!node.repository.archived) {
        touch(node.repository.fullName, node.updatedAt);
      }
    }
    for (const { fullName, pushedAt } of props.pushed) {
      touch(fullName, pushedAt);
    }

    const kept = new Map<string, string>();
    for (const fullName of [
      ...props.watched.toSorted(),
      ...props.failing.toSorted(),
    ]) {
      kept.set(
        fullName.toLowerCase(),
        kept.get(fullName.toLowerCase()) ?? fullName,
      );
    }
    const ranked = [...activeAt.entries()]
      .filter(([fullName]) => !kept.has(fullName.toLowerCase()))
      .sort(
        ([nameA, atA], [nameB, atB]) => atB - atA || nameA.localeCompare(nameB),
      )
      .map(([fullName]) => fullName);
    const ordered = [...kept.values(), ...ranked];

    return {
      fullNames: ordered.slice(0, maxActiveRepositories),
      truncated: ordered.length > maxActiveRepositories,
    };
  }
}
