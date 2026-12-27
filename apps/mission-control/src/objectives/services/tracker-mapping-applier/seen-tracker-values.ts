import type { MappedItem } from '#src/objectives/contracts/tracker-mappings/mapped-item.ts';
import type {
  SeenTrackerValue,
  TrackerMappingProvider,
  TrackerValueSource,
} from '#src/objectives/contracts/tracker-mappings/tracker-mappings.ts';

const statusLabelPattern = /^\s*status\s*:/iu;

/**
 * The values a read met in one scope, which a person can place in a stage row. Only what the
 * tracker itself said counts, so the names Dash makes up for a GitHub issue (“Open”, “Done”,
 * “Not planned”, “Duplicate”) are never among them. Of GitHub's labels only `status:` ones count.
 */
export class SeenTrackerValues {
  /**
   * Each value of `items` once, with how many of the `tickets` carry it. A value only an
   * initiative or epic carries counts none.
   */
  static of(props: {
    provider: TrackerMappingProvider;
    items: readonly MappedItem[];
    tickets: ReadonlySet<MappedItem>;
  }): SeenTrackerValue[] {
    const seen = new Map<string, SeenTrackerValue>();
    for (const item of props.items) {
      const counted = props.tickets.has(item) ? 1 : 0;
      for (const [kind, value] of SeenTrackerValues.carried(
        props.provider,
        item,
      )) {
        const key = JSON.stringify([kind, value]);
        const ticketCount = (seen.get(key)?.ticketCount ?? 0) + counted;
        seen.set(key, { kind, value, ticketCount });
      }
    }
    return [...seen.values()];
  }

  private static carried(
    provider: TrackerMappingProvider,
    item: MappedItem,
  ): [TrackerValueSource, string][] {
    if (provider === 'jira') {
      return [['status', item.statusName]];
    }
    const labels = [...new Set(item.statusLabels)]
      .filter((label) => statusLabelPattern.test(label))
      .map((label): [TrackerValueSource, string] => ['label', label]);
    return item.projectStatus === null
      ? labels
      : [...labels, ['project_status', item.projectStatus]];
  }
}
