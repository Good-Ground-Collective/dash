import type { TrackerValueSource } from '#lib/api/tracker-mappings/tracker-mapping-contracts.ts';

/** The sources a GitHub stage row can read its values from, as its select offers them. */
export class SourceLabels {
  static readonly GITHUB: readonly TrackerValueSource[] = [
    'label',
    'project_status',
  ];

  static of(source: TrackerValueSource): string {
    if (source === 'label') return 'Label';
    return source === 'project_status' ? 'Project Status' : 'Status';
  }
}
