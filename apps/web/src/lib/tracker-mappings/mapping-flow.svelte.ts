import { z } from 'zod';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import type {
  TrackerMapping,
  TrackerValueSource,
  WorkItemStage,
} from '#lib/api/tracker-mappings/tracker-mapping-contracts.ts';
import type { TrackerMappings } from '#lib/api/tracker-mappings/tracker-mappings.ts';
import { MappingRowMissingError } from '#lib/tracker-mappings/mapping-flow-errors.ts';
import { StageLabels } from '#lib/tracker-mappings/stage-labels.ts';
import {
  type ChosenSources,
  MappingView,
  type StageRow,
  type UnmappedValue,
} from '#lib/tracker-mappings/mapping-view.ts';

export const mappingFlowPropsSchema = z.object({
  client: z.custom<TrackerMappings>(),
  mapping: z.custom<TrackerMapping>(),
});

interface RowChange {
  stage: WorkItemStage;
  source: TrackerValueSource;
  values: string[];
}

/**
 * The changes a person makes to one mapping's stage rows. A change shows at once and is rolled
 * back when Mission Control refuses it. One change is saved at a time, since each replaces its
 * whole row. An empty GitHub row holds no source on the server, so the chosen one is held here.
 */
export class MappingFlowSvelte {
  saving = $state(false);
  problem = $state<string | null>(null);
  private readonly client: TrackerMappings;
  private held: TrackerMapping;
  private chosen: ChosenSources;
  private changes = 0;
  private write: Promise<void> = Promise.resolve();

  constructor(props: z.input<typeof mappingFlowPropsSchema>) {
    const valid = mappingFlowPropsSchema.parse(props);
    this.client = valid.client;
    this.held = $state.raw(valid.mapping);
    this.chosen = $state.raw({});
  }

  get mapping(): TrackerMapping {
    return this.held;
  }

  get rows(): StageRow[] {
    return MappingView.rows(this.held, this.chosen);
  }

  get unmapped(): UnmappedValue[] {
    return MappingView.unmapped(this.held);
  }

  async place(stage: WorkItemStage, value: string): Promise<void> {
    const row = this.row(stage);
    await this.save({
      stage,
      source: row.source,
      values: [...row.values, value],
    });
  }

  async remove(stage: WorkItemStage, value: string): Promise<void> {
    const row = this.row(stage);
    await this.save({
      stage,
      source: row.source,
      values: row.values.filter((held) => held !== value),
    });
  }

  /** Clears the row's values, which belong to the source it read before. */
  async changeSource(
    stage: WorkItemStage,
    source: TrackerValueSource,
  ): Promise<void> {
    if (this.row(stage).values.length === 0) {
      this.chosen = { ...this.chosen, [stage]: source };
      return;
    }
    await this.save({ stage, source, values: [] });
  }

  /** Reads the mapping again, after any save under way, so an older read never replaces it. */
  async refresh(): Promise<void> {
    await this.write;
    const changes = this.changes;
    const read = await this.client.get(this.held.id);
    if (changes !== this.changes) {
      await this.refresh();
      return;
    }
    this.held = read;
  }

  private row(stage: WorkItemStage): StageRow {
    const row = this.rows.find((candidate) => candidate.stage === stage);
    if (row === undefined) {
      throw new MappingRowMissingError({ stage });
    }
    return row;
  }

  private async save(change: RowChange): Promise<void> {
    if (this.saving) return;
    this.saving = true;
    this.problem = null;
    this.changes += 1;

    this.write = this.send(change);
    await this.write;
    this.saving = false;
  }

  private async send(change: RowChange): Promise<void> {
    const before = { mapping: this.held, chosen: this.chosen };
    this.chosen = { ...this.chosen, [change.stage]: change.source };
    this.held = MappingView.withRow(this.held, change);

    try {
      this.held = await this.client.setStage({
        mappingId: this.held.id,
        stage: change.stage,
        values: change.values,
        source: this.held.provider === 'github' ? change.source : undefined,
      });
    } catch (cause) {
      this.held = before.mapping;
      this.chosen = before.chosen;
      await this.explain(cause, change.stage);
    }
  }

  /** A 409 means the page is behind, so it reads the mapping again. */
  private async explain(cause: unknown, stage: WorkItemStage): Promise<void> {
    const status = cause instanceof MissionControlError ? cause.status : null;
    if (status === 401) {
      this.problem = 'Your session ended. Sign in again to change mappings.';
      return;
    }

    this.problem =
      status === 409
        ? 'That value is already mapped to another stage.'
        : `Dash couldn’t save the ${StageLabels.of(stage)} row. Try again.`;
    if (status === 409) {
      this.held = await this.client.get(this.held.id).catch(() => this.held);
    }
  }
}
