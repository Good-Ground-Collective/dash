import type {
  FieldMapping,
  PriorityChoice,
} from '#lib/api/field-mapping/field-mapping-contracts.ts';

const priorityLabels = {
  P1: 'P1',
  P2: 'P2',
  P3: 'P3',
  none: 'None',
} satisfies Record<PriorityChoice, string>;

/** What the priority and due date mapping says on the Status mapping page. */
export class FieldMappingWording {
  static readonly PRIORITIES: readonly PriorityChoice[] = [
    'P1',
    'P2',
    'P3',
    'none',
  ];

  static readonly LOAD_FAILED =
    'Dash couldn’t list your priority and due date mapping. Reload to try again.';

  static readonly SAVE_FAILED = 'Dash couldn’t save that. Try again.';

  static readonly RESET_FAILED = 'Dash couldn’t reset that. Try again.';

  static readonly FIELDS_FAILED = 'Dash couldn’t list the fields.';

  static readonly SIGNED_OUT =
    'Your session ended. Sign in again to change your mapping.';

  static priority(choice: PriorityChoice): string {
    return priorityLabels[choice];
  }

  /** What sits under a scope's title, naming the site or account when the title doesn't. */
  static source(
    mapping: Pick<
      FieldMapping,
      'provider' | 'scopeNodeId' | 'title' | 'account'
    >,
  ): string {
    const where = mapping.provider === 'jira' ? mapping.title : mapping.account;
    return where === mapping.scopeNodeId
      ? 'Priority and due date'
      : `Priority and due date · ${where}`;
  }

  static saved(scope: string): string {
    return `Saved the mapping for ${scope}.`;
  }
}
