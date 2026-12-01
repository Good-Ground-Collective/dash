import {
  type ObjectivesFilter,
  objectivesFilterReading,
} from '#src/objectives/contracts/objectives-settings.ts';
import type { ObjectivesSettingsRepository } from '#src/objectives/repositories/objectives-settings/objectives-settings-repository.ts';

/** Each person's chosen filter in memory, the default for anyone who never chose. */
export class InMemoryObjectivesSettings implements ObjectivesSettingsRepository {
  private readonly filters = new Map<string, ObjectivesFilter>();

  async filter(props: { userId: string }): Promise<ObjectivesFilter> {
    return this.filters.get(props.userId) ?? objectivesFilterReading.parse({});
  }

  async setFilter(props: {
    userId: string;
    filter: ObjectivesFilter;
  }): Promise<void> {
    this.filters.set(props.userId, props.filter);
  }
}
