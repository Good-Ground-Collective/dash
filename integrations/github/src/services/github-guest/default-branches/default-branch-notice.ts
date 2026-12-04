import type { OrganizationRepositoryList } from '#src/services/github-guest/default-branches/github-guest-organization-repositories.ts';

/** What a person is told when a default-branch read did not reach every repository their watches cover. */
export class DefaultBranchNotice {
  /** Null when the read reached everything: nothing matched beyond the cap, and the organization's list was read in full or not needed. `listed` is null when no rule could cover the organization, so its repositories were not listed. */
  static of(props: {
    organization: string;
    cap: number;
    matched: number;
    listed: OrganizationRepositoryList | null;
  }): string | null {
    const { organization, cap, matched, listed } = props;
    const sentences: string[] = [];
    if (matched > cap) {
      sentences.push(
        `Dash reads at most ${String(cap)} repositories per sync for ${organization}; ${String(matched - cap)} more matched your watch rules.`,
      );
    }
    if (listed?.refused === true) {
      sentences.push(
        `GitHub would not list ${organization}’s repositories to this token, so watch rules cannot match them. Repositories you watch by name are still read.`,
      );
    } else if (listed !== null && !listed.complete) {
      sentences.push(
        `Dash listed only the first ${String(listed.repositories.length)} repositories of ${organization}, so a watch rule may match more than it reads.`,
      );
    }
    return sentences.length === 0 ? null : sentences.join(' ');
  }
}
