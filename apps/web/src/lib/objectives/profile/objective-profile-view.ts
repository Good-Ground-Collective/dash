import type { ObjectiveDetail as ObjectiveProfile } from '#lib/api/objective-detail/objective-detail-contracts.ts';

/** Who builds the objective, as its header shows them. */
export interface ObjectiveEngineerView {
  name: string;
  avatarUrl: string | null;
  /** True when a Jira epic took its idea’s Engineer, which the header says with “from the idea”. */
  fromIdea: boolean;
}

/** What Mission Control stored about an objective, as its page shows it. */
export class ObjectiveProfileView {
  /** `null` when the tracker names no engineer. */
  static engineer(profile: ObjectiveProfile): ObjectiveEngineerView | null {
    if (profile.engineer === null) return null;
    return {
      name: profile.engineer.name,
      avatarUrl: profile.engineer.avatarUrl,
      fromIdea: profile.engineer.inherited,
    };
  }

  /** The Markdown as stored, or `null` when the tracker has none or only blank text. */
  static description(profile: ObjectiveProfile): string | null {
    if (profile.description === null) return null;
    return profile.description.trim() === '' ? null : profile.description;
  }
}
