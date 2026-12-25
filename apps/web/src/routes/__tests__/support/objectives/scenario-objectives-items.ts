import { DashV1ObjectivesItems } from './dash-v1-objectives-items.ts';
import { JiraObjectivesItems } from './jira-objectives-items.ts';
import { ObjectivesItems, type StubObjective } from './objectives-items.ts';
import { OverviewObjectivesItems } from './overview/overview-objectives-items.ts';

/** The initiatives each stub scenario lists: none until the tracker is connected and read. */
export class ScenarioObjectivesItems {
  static of(scenario: string): StubObjective[] {
    if (scenario === 'dash-v1') return DashV1ObjectivesItems.initiatives();
    if (scenario.startsWith('overview')) {
      return OverviewObjectivesItems.initiatives();
    }
    if (scenario === 'with-jira') {
      return [
        ...ObjectivesItems.initiatives(),
        ...JiraObjectivesItems.initiatives(),
      ];
    }
    if (scenario === 'populated' || scenario === 'sync-error') {
      return ObjectivesItems.initiatives();
    }
    return [];
  }
}
