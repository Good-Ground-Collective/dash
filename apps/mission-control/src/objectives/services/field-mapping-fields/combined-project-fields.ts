import type { MappableField } from '@dash/integrations-core';

/**
 * The fields of several Projects as one list, since an organization maps one field name for all of
 * them.
 */
export class CombinedProjectFields {
  /**
   * One field for each name and kind, in the order first seen, with every option any Project
   * gives it. Its `id` is the name, because each Project gives the field an id of its own.
   */
  static of(projects: readonly (readonly MappableField[])[]): MappableField[] {
    const combined = new Map<string, MappableField>();

    for (const { name, kind, options } of projects.flat()) {
      const key = JSON.stringify([name, kind]);
      const known = combined.get(key)?.options ?? [];
      combined.set(key, {
        id: name,
        name,
        kind,
        options: [...new Set([...known, ...options])],
      });
    }
    return [...combined.values()];
  }
}
