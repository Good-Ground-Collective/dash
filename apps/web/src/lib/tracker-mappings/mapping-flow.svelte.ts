import { z } from 'zod';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import type {
  ChosenField,
  TrackerMapping,
  TrackerPriority,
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
import {
  type PriorityRow,
  PriorityView,
} from '#lib/tracker-mappings/priority-view.ts';

export const mappingFlowPropsSchema = z.object({
  client: z.custom<TrackerMappings>(),
  mapping: z.custom<TrackerMapping>(),
});

interface RowChange {
  stage: WorkItemStage;
  source: TrackerValueSource;
  values: string[];
}

interface Change {
  /** Shows the change before Mission Control answers. */
  show: () => void;
  send: () => Promise<TrackerMapping>;
  /** What the change was saving, as a refusal names it. */
  subject: string;
  /** What a value another row holds is refused with. */
  taken?: string;
}

/**
 * The changes a person makes to one mapping's rows and fields. A change shows at once and is
 * rolled back when Mission Control refuses it. One change is saved at a time, since each
 * replaces its whole row. An empty GitHub row holds no source on the server, so the chosen one is
 * held here.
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

  get priorityRows(): PriorityRow[] {
    return PriorityView.rows(this.held);
  }

  async place(stage: WorkItemStage, value: string): Promise<void> {
    const row = this.row(stage);
    await this.saveStage({
      stage,
      source: row.source,
      values: [...row.values, value],
    });
  }

  async remove(stage: WorkItemStage, value: string): Promise<void> {
    const row = this.row(stage);
    await this.saveStage({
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
    await this.saveStage({ stage, source, values: [] });
  }

  async setPriorityField(field: ChosenField | null): Promise<void> {
    await this.save({
      show: () => {
        this.held = PriorityView.withField(this.held, field);
      },
      send: async () =>
        this.client.setPriorityField({ mappingId: this.held.id, field }),
      subject: 'the priority field',
    });
  }

  async placePriority(priority: TrackerPriority, value: string): Promise<void> {
    await this.savePriority(priority, [
      ...this.priorityValues(priority),
      value,
    ]);
  }

  async removePriority(
    priority: TrackerPriority,
    value: string,
  ): Promise<void> {
    await this.savePriority(
      priority,
      this.priorityValues(priority).filter((held) => held !== value),
    );
  }

  async setDueDateField(field: ChosenField | null): Promise<void> {
    await this.save({
      show: () => {
        this.held = { ...this.held, dueDateField: field };
      },
      send: async () =>
        this.client.setDueDateField({ mappingId: this.held.id, field }),
      subject: 'the due date field',
    });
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
      throw new MappingRowMissingError({ row: stage });
    }
    return row;
  }

  private priorityValues(priority: TrackerPriority): string[] {
    const row = this.held.priority.rows.find(
      (candidate) => candidate.priority === priority,
    );
    if (row === undefined) {
      throw new MappingRowMissingError({ row: priority });
    }
    return row.values;
  }

  private async saveStage(change: RowChange): Promise<void> {
    const { stage, source, values } = change;
    await this.save({
      show: () => {
        this.chosen = { ...this.chosen, [stage]: source };
        this.held = MappingView.withRow(this.held, change);
      },
      send: async () =>
        this.client.setStage({
          mappingId: this.held.id,
          stage,
          values,
          source: this.held.provider === 'github' ? source : undefined,
        }),
      subject: `the ${StageLabels.of(stage)} row`,
      taken: 'That value is already mapped to another stage.',
    });
  }

  private async savePriority(
    priority: TrackerPriority,
    values: string[],
  ): Promise<void> {
    await this.save({
      show: () => {
        this.held = PriorityView.withRow(this.held, { priority, values });
      },
      send: async () =>
        this.client.setPriority({
          mappingId: this.held.id,
          priority,
          values,
        }),
      subject: `the ${priority} row`,
      taken: 'That value is already mapped to another priority.',
    });
  }

  private async save(change: Change): Promise<void> {
    if (this.saving) return;
    this.saving = true;
    this.problem = null;
    this.changes += 1;

    this.write = this.send(change);
    await this.write;
    this.saving = false;
  }

  private async send(change: Change): Promise<void> {
    const before = { mapping: this.held, chosen: this.chosen };
    change.show();

    try {
      this.held = await change.send();
    } catch (cause) {
      this.held = before.mapping;
      this.chosen = before.chosen;
      await this.explain(cause, change);
    }
  }

  /** A 409 means the page is behind, so it reads the mapping again. */
  private async explain(cause: unknown, change: Change): Promise<void> {
    const refusal = cause instanceof MissionControlError ? cause : null;
    if (refusal?.status === 401) {
      this.problem = 'Your session ended. Sign in again to change mappings.';
      return;
    }

    const isTaken =
      refusal?.status === 409 && refusal.code !== 'PRIORITY_FIELD_NOT_CHOSEN';
    this.problem =
      (isTaken ? change.taken : undefined) ??
      `Dash couldn’t save ${change.subject}. Try again.`;
    if (refusal?.status === 409) {
      this.held = await this.client.get(this.held.id).catch(() => this.held);
    }
  }
}
