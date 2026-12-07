import { ObjectivesActivityStub } from '#support/objectives/activity/objectives-activity-stub.ts';
import { ObjectivesMissionStub } from '#support/objectives/mission/objectives-mission-stub.ts';

/** What the person's agents did for an objective, as `ObjectivesStub` serves it: the mission over the passkeys epic and the artifacts and questions over the Public launch initiative. */
export class ObjectivesAgentWorkStub {
  private readonly missions = new ObjectivesMissionStub();
  private readonly activity = new ObjectivesActivityStub();

  reset(): void {
    this.missions.reset();
    this.activity.reset();
  }

  /** The stub's answer when `url` is a mission or activity route or hook, `null` for any other. */
  answer(props: {
    url: URL;
    signedIn: boolean;
    publish: (frame: { type: string; data: object }) => void;
  }): { status: number; body: object } | null {
    return this.missions.answer(props) ?? this.activity.answer(props);
  }
}
