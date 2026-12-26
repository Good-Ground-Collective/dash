import { ObjectivesAttentionStub } from '#support/objectives/attention/objectives-attention-stub.ts';
import { ObjectivesActivityStub } from '#support/objectives/activity/objectives-activity-stub.ts';
import { ObjectivesNotesStub } from '#support/objectives/notes/objectives-notes-stub.ts';
import { ObjectivesMissionStartStub } from '#support/objectives/mission/objectives-mission-start-stub.ts';
import { ObjectivesMissionStub } from '#support/objectives/mission/objectives-mission-stub.ts';

/**
 * What the person's agents did for an objective, as `ObjectivesStub` serves it: the mission and the
 * notes over the passkeys epic, the artifacts and questions over the Public launch initiative, and
 * the tickets that are stuck.
 */
export class ObjectivesAgentWorkStub {
  private readonly missions = new ObjectivesMissionStub();
  private readonly starts = new ObjectivesMissionStartStub();
  private readonly activity = new ObjectivesActivityStub();
  private readonly notes = new ObjectivesNotesStub();
  private readonly attention = new ObjectivesAttentionStub();

  reset(): void {
    this.missions.reset();
    this.starts.reset();
    this.activity.reset();
    this.notes.reset();
    this.attention.reset();
  }

  /**
   * The stub's answer when `url` is a mission, activity, attention or notes route or hook, `null`
   * for any other.
   */
  answer(props: {
    url: URL;
    method: string;
    body: string;
    signedIn: boolean;
    publish: (frame: { type: string; data: object }) => void;
  }): { status: number; body: object } | null {
    const startOrAttention =
      this.starts.answer(props) ?? this.attention.answer(props);
    if (startOrAttention !== null) return startOrAttention;
    const mission = this.missions.answer(props);
    return mission ?? this.activity.answer(props) ?? this.notes.answer(props);
  }
}
