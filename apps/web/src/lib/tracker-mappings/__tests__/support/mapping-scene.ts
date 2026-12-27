import { HttpTrackerMappings } from '#lib/api/tracker-mappings/tracker-mappings.ts';
import { ServedMapping } from '#lib/tracker-mappings/__tests__/support/served-mapping.ts';
import { MappingFlowSvelte } from '#lib/tracker-mappings/mapping-flow.svelte.ts';
import type { StageRow } from '#lib/tracker-mappings/mapping-view.ts';

/** A flow over the served mapping, and what its rows show. */
export class MappingScene {
  readonly served = new ServedMapping();
  readonly flow = new MappingFlowSvelte({
    client: new HttpTrackerMappings({
      baseUrl: 'https://api.example.test',
      fetch: this.served.fetch,
    }),
    mapping: ServedMapping.seeded(),
  });

  values(stage: string): string[] | undefined {
    return this.row(stage)?.values;
  }

  offered(stage: string): string[] | undefined {
    return this.row(stage)?.offered.map(({ value }) => value);
  }

  placed(priority: string): string[] | undefined {
    return this.priorityRow(priority)?.values;
  }

  unplaced(priority: string): string[] | undefined {
    return this.priorityRow(priority)?.offered.map(({ value }) => value);
  }

  private priorityRow(priority: string) {
    return this.flow.priorityRows.find((row) => row.priority === priority);
  }

  private row(stage: string): StageRow | undefined {
    return this.flow.rows.find((row) => row.stage === stage);
  }
}
