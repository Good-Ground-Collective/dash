import type {
  TrackerMapping,
  TrackerValueSource,
  WorkItemStage,
} from '#lib/api/tracker-mappings/tracker-mapping-contracts.ts';
import { StageLabels } from '#lib/tracker-mappings/stage-labels.ts';

export type ChosenSources = Partial<Record<WorkItemStage, TrackerValueSource>>;

export interface OfferedValue {
  value: string;
  ticketCount: number;
}

export interface StageRow {
  stage: WorkItemStage;
  label: string;
  /** Where the row reads its values: what it holds, else what the person chose for it. */
  source: TrackerValueSource;
  values: string[];
  /** The values of the row's source that no row holds. */
  offered: OfferedValue[];
}

export type UnmappedValue = TrackerMapping['values'][number];

/** A mapping as its Statuses table shows it. */
export class MappingView {
  /** Every value reads have met that no row holds. */
  static unmapped(mapping: TrackerMapping): UnmappedValue[] {
    return mapping.values.filter(
      ({ source, value }) =>
        !mapping.stages.some(
          (row) => row.source === source && row.values.includes(value),
        ),
    );
  }

  static rows(mapping: TrackerMapping, chosen: ChosenSources): StageRow[] {
    const unmapped = MappingView.unmapped(mapping);
    const emptySource = mapping.provider === 'jira' ? 'status' : 'label';

    return mapping.stages.map(({ stage, source: held, values }) => {
      const source = held ?? chosen[stage] ?? emptySource;
      return {
        stage,
        label: StageLabels.of(stage),
        source,
        values,
        offered: unmapped.filter((free) => free.source === source),
      };
    });
  }

  /** The mapping with one stage row replaced, as it will read once the change is saved. */
  static withRow(
    mapping: TrackerMapping,
    change: {
      stage: WorkItemStage;
      source: TrackerValueSource;
      values: string[];
    },
  ): TrackerMapping {
    const source =
      mapping.provider === 'github' && change.values.length === 0
        ? null
        : change.source;
    return {
      ...mapping,
      stages: mapping.stages.map((row) =>
        row.stage === change.stage
          ? { stage: row.stage, source, values: change.values }
          : row,
      ),
    };
  }
}
