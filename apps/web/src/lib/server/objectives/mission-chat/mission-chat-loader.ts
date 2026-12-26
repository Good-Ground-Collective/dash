import type { ServerLoadEvent } from '@sveltejs/kit';
import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import type { MissionChat } from '#lib/api/objective-missions/objective-mission-contracts.ts';
import { HttpObjectives } from '#lib/api/objectives.ts';
import { HttpTaskChat } from '#lib/api/tasks/http-task-chat.ts';
import { ObjectivePageDependencies } from '#lib/objectives/mission/chat/objective-page-dependencies.ts';
import {
  TaskChatReader,
  type TaskChatState,
  type TaskTranscriptState,
} from '#lib/server/tasks/task-chat-reader.ts';

export const missionChatLoaderPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type MissionChatLoaderProps = z.input<
  typeof missionChatLoaderPropsSchema
>;

export type MissionChatTranscriptEvent = Pick<
  ServerLoadEvent,
  'params' | 'fetch' | 'depends'
>;

export interface MissionChatTranscriptData {
  /** The mission chat's stored lines, `null` when the objective has no mission chat. */
  missionTranscript: TaskTranscriptState | null;
}

/** Reads the chat of the mission on an objective's page. A failed read never fails the page. */
export interface MissionChatLoader {
  /** The transcript, read apart from the page so a live refresh leaves it alone. */
  readonly transcript: (
    event: MissionChatTranscriptEvent,
  ) => Promise<MissionChatTranscriptData>;
  /** The chat's task, which the page reads again with each change. */
  readonly task: (props: {
    fetch: typeof fetch;
    chat: MissionChat | null;
  }) => Promise<TaskChatState | null>;
}

export class MissionControlMissionChatLoader implements MissionChatLoader {
  private readonly apiBaseUrl: string;

  constructor(props: MissionChatLoaderProps) {
    this.apiBaseUrl = missionChatLoaderPropsSchema.parse(props).apiBaseUrl;
  }

  readonly transcript = async (
    event: MissionChatTranscriptEvent,
  ): Promise<MissionChatTranscriptData> => {
    event.depends(ObjectivePageDependencies.MISSION_TRANSCRIPT);
    const objectiveId = event.params['id'];
    if (objectiveId === undefined) return { missionTranscript: null };

    let chat: MissionChat | null;
    try {
      ({ missionChat: chat } = await new HttpObjectives({
        baseUrl: this.apiBaseUrl,
        fetch: event.fetch,
      }).mission({ id: objectiveId }));
    } catch (error) {
      console.warn(
        `Mission Control did not send the mission over ${objectiveId} for its transcript: ${String(error)}`,
      );
      return { missionTranscript: { status: 'failed' } };
    }
    if (chat === null) return { missionTranscript: null };

    return {
      missionTranscript: await TaskChatReader.transcript({
        client: this.client(event.fetch),
        taskId: chat.taskId,
      }),
    };
  };

  readonly task = async (props: {
    fetch: typeof fetch;
    chat: MissionChat | null;
  }): Promise<TaskChatState | null> => {
    if (props.chat === null) return null;
    return TaskChatReader.read({
      client: this.client(props.fetch),
      taskId: props.chat.taskId,
    });
  };

  private client(fetcher: typeof fetch): HttpTaskChat {
    return new HttpTaskChat({ baseUrl: this.apiBaseUrl, fetch: fetcher });
  }
}
