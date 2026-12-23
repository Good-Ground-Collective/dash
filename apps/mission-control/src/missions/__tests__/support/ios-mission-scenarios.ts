import type { MissionStatus } from '@good-ground-collective/agentic-communication-standards';
import { expect } from 'vitest';

import { bench } from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { IosMissionReports } from '#src/missions/__tests__/support/ios-mission-reports.ts';
import { MissionsHarness } from '#src/missions/__tests__/support/missions-harness.ts';
import { missionStopExpiryMilliseconds } from '#src/missions/contracts/mission-stop.ts';
import {
  type ObjectiveMissionResponse,
  objectiveMissionResponseSchema,
} from '#src/missions/contracts/objective-mission.ts';
import { fixedNow } from '#src/objectives/__tests__/support/objectives-fixtures.ts';

const reporterName = 'desk-bench';

const epic = {
  nodeId: 'epicNode',
  url: 'https://github.com/example/widgets/issues/662',
};

const initiative = {
  nodeId: 'projectNode',
  url: 'https://github.com/orgs/example/projects/4',
};

type StopProgress = 'pending' | 'delivered' | 'expired';

/** What `GET /objectives/:id/mission` answers after each mission the iOS app's tests decode. The caller pins `Date` to `fixedNow`, and every server started here is stopped before the answer is returned. */
export class IosMissionScenarios {
  static async all(): Promise<[string, ObjectiveMissionResponse][]> {
    const reports: [string, MissionStatus | null, StopProgress?][] = [
      ['mission-running-epic', IosMissionReports.runningEpic()],
      ['mission-initiative', IosMissionReports.initiative()],
      ['mission-unknown-action', IosMissionReports.unknownAction()],
      ['mission-complete', IosMissionReports.complete()],
      ['mission-stop-pending', IosMissionReports.runningEpic(), 'pending'],
      ['mission-stop-delivered', IosMissionReports.runningEpic(), 'delivered'],
      ['mission-stop-expired', IosMissionReports.runningEpic(), 'expired'],
      ['mission-none', null],
    ];
    const answers: [string, ObjectiveMissionResponse][] = [];
    for (const [name, report, stop] of reports) {
      answers.push([name, await IosMissionScenarios.answer(report, stop)]);
    }
    return answers;
  }

  private static async answer(
    report: MissionStatus | null,
    stop: StopProgress | undefined,
  ): Promise<ObjectiveMissionResponse> {
    const served = await MissionsHarness.start();
    served.clock.set(fixedNow);
    const id =
      report?.payload.scope.kind === 'initiative'
        ? initiative.nodeId
        : epic.nodeId;
    await served.trackObjectives({
      provider: 'github',
      initiatives: [initiative],
      epics: [epic],
    });

    if (report !== null) {
      const authorization = await served.keyFor(bench);
      const stored = await served.report({
        reporterName,
        authorization,
        body: report,
      });
      expect(stored.body).toEqual({ outcome: 'stored' });
      if (stop !== undefined) {
        await IosMissionScenarios.askToStop({
          served,
          id,
          authorization,
          progress: stop,
        });
      }
    }

    const response = await served.objectiveMission({ id });
    expect(response.statusCode).toBe(200);
    await served.stop();
    return objectiveMissionResponseSchema.parse(response.body);
  }

  private static async askToStop(props: {
    served: MissionsHarness;
    id: string;
    authorization: string;
    progress: StopProgress;
  }): Promise<void> {
    const { served, authorization } = props;
    const requested = await served.requestStop({ id: props.id });
    const { id: stopId } = MissionsHarness.stopOf(requested);

    if (props.progress === 'delivered') {
      const acknowledged = await served.acknowledgeStops({
        reporterName,
        authorization,
        stopIds: [stopId],
      });
      expect(acknowledged.body).toMatchObject({ delivered: [stopId] });
    }
    if (props.progress === 'expired') {
      served.clock.advance(missionStopExpiryMilliseconds);
    }
  }
}
