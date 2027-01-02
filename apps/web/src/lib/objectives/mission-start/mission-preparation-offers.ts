import type {
  MissionPreparation,
  MissionReadiness,
} from '#lib/api/objective-missions/objective-mission-contracts.ts';

/** Whether the Start mission sheet offers a preparation chat, and whether one can be asked for. */
export class MissionPreparationOffers {
  /**
   * `null` for work outside GitHub, when a chat wouldn't help, or when Mission Control is too old
   * to say whether and where one can run.
   */
  static of(props: {
    provider: string;
    preparation: MissionReadiness['preparation'];
  }): MissionPreparation | null {
    const { provider, preparation } = props;
    if (provider !== 'github' || preparation === undefined) return null;
    return 'available' in preparation && preparation.helps ? preparation : null;
  }

  /** `checked` says the answer the offer came from is for the choices on screen. */
  static canPrepare(props: {
    offered: MissionPreparation | null;
    checked: boolean;
    repository: string;
  }): boolean {
    const { offered, checked, repository } = props;
    return (
      offered !== null &&
      offered.available &&
      checked &&
      (offered.repository !== null || repository !== '')
    );
  }
}
