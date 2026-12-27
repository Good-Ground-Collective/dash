import type { PriorityValue } from '#src/objectives/contracts/field-mapping.ts';
import { PriorityDefaults } from '#src/objectives/definitions/priority-defaults/priority-defaults.ts';
import type { TrackerFieldMapping } from '#src/objectives/repositories/tracker-mappings/tracker-field-repository.ts';

/** How a mapping's rows read as the choices a person made against the default rule. */
export class FieldMappingValues {
  /**
   * Each value of the chosen priority field. A value in its default row, or in none when the rule
   * gives none, has no override.
   */
  static of(mapping: TrackerFieldMapping | undefined): PriorityValue[] {
    if (mapping === undefined || mapping.priorityField === null) {
      return [];
    }
    const placed = new Map(
      mapping.priorities.map(({ value, priority }) => [value, priority]),
    );
    return [...new Set([...mapping.seenPriorities, ...placed.keys()])]
      .toSorted((left, right) => left.localeCompare(right))
      .map((rawValue) => {
        const defaultPriority = PriorityDefaults.of(rawValue);
        const priority = placed.get(rawValue) ?? null;
        return {
          rawValue,
          defaultPriority,
          overridePriority:
            priority === defaultPriority ? null : (priority ?? 'none'),
        };
      });
  }
}
