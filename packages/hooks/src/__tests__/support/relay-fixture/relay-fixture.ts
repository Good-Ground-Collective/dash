import { readFile, writeFile } from 'node:fs/promises';

import { vi } from 'vitest';

import { AnswerFiles } from '#src/__tests__/support/answer-files/answer-files.js';
import type { ScratchState } from '#src/__tests__/support/scratch-state.js';
import { MissionControlMailbox } from '#src/services/mission-control-mailbox/mission-control-mailbox.js';

interface RelayFixtureBinding {
  state?: ScratchState;
}

/** One open question, and the answer file and caches the relay writes for it, in the scratch state a test binds. */
export class RelayFixture {
  static readonly QUESTION = AnswerFiles.QUESTION_ID;
  static readonly SESSION = 'session-a';

  private static readonly BOUND: RelayFixtureBinding = {};

  static bind(state: ScratchState): void {
    RelayFixture.BOUND.state = state;
  }

  static answer(): object {
    return JSON.parse(AnswerFiles.envelope());
  }

  /** Delivers nothing yet: puts the question's envelope in the session's mailbox and returns where its answer file will appear. */
  static async openQuestion(): Promise<string> {
    const state = RelayFixture.state();
    const mailbox = await state.createSession(RelayFixture.SESSION);
    await state.writeEnvelope(RelayFixture.SESSION, RelayFixture.QUESTION);
    return mailbox.answerFile(RelayFixture.QUESTION);
  }

  /** Leaves only an owed acknowledgement for the question, as a relay killed between saving it and sending it would. */
  static async owePendingAck(): Promise<void> {
    await writeFile(
      RelayFixture.state().config.openQuestionsPath,
      JSON.stringify({
        questionIds: [],
        pendingAckIds: [RelayFixture.QUESTION],
      }),
    );
  }

  /** Saves each question as opened that many milliseconds ago, as a relay that delivered it then would have. */
  static async saveOpenQuestionsAged(
    ageByQuestion: Record<string, number>,
  ): Promise<void> {
    const now = Date.now();
    await writeFile(
      RelayFixture.state().config.openQuestionsPath,
      JSON.stringify({
        questionIds: Object.keys(ageByQuestion),
        pendingAckIds: [],
        openedAtMs: Object.fromEntries(
          Object.entries(ageByQuestion).map(([id, ageMs]) => [id, now - ageMs]),
        ),
      }),
    );
  }

  /** Until the returned spy is restored, Mission Control answers every acknowledgement with no ids at all. */
  static confirmNothing() {
    return vi
      .spyOn(MissionControlMailbox.prototype, 'ackAnswers')
      .mockResolvedValue({ delivered: [], ignoredIds: [] });
  }

  static async pendingAckIds(): Promise<string[]> {
    const text = await readFile(
      RelayFixture.state().config.openQuestionsPath,
      'utf8',
    );
    return JSON.parse(text).pendingAckIds;
  }

  static async openQuestions(): Promise<string[]> {
    const text = await readFile(
      RelayFixture.state().config.openQuestionsPath,
      'utf8',
    );
    return JSON.parse(text).questionIds;
  }

  static async awayCache(): Promise<{
    away: boolean;
    updatedAt: string | null;
    fetchedAt: string;
  }> {
    return JSON.parse(
      await readFile(RelayFixture.state().config.awayCachePath, 'utf8'),
    );
  }

  private static state(): ScratchState {
    if (RelayFixture.BOUND.state === undefined) {
      throw new Error('RelayFixture.bind must run before a test uses it');
    }
    return RelayFixture.BOUND.state;
  }
}
