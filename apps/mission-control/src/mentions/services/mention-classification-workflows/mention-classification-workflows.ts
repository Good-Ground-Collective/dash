import { DBOS } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import { MentionClassificationNotRegisteredError } from '#src/mentions/errors.ts';
import type { MentionClassification } from '#src/mentions/services/mention-classification/mention-classification.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';

const queueName = 'mention-classification';
export const mentionClassificationScheduleName =
  'mention-classification-every-5-minutes';

const mentionClassificationWorkflowsPropsSchema = z.object({
  classification: z.custom<MentionClassification>(),
});

type MentionWorkflow = (
  mentionId: string,
  workspaceId?: string,
) => Promise<void>;
type ScheduledWorkflow = (firedAt: Date) => Promise<void>;

/**
 * Durable judging of collected mentions. Every five minutes the schedule enqueues one workflow
 * for each mention still to judge, on a queue that takes one at a time so the monthly budget
 * check stays honest. A mention is judged in one step that only reads and calls the model, and
 * stored in the next, so a replay never calls the model twice. A call that fails leaves the
 * mention shown and is tried again by a later run, after a wait that doubles, a few times.
 * A run whose input has no workspace id does nothing: deploy recovery can rewind one queued
 * with only a mention id, and the schedule queues that mention again with its workspace.
 */
export class MentionClassificationWorkflows implements WorkflowModule {
  private readonly classification: MentionClassification;
  private registered: {
    mention: MentionWorkflow;
    scheduled: ScheduledWorkflow;
  } | null = null;

  constructor(
    props: z.input<typeof mentionClassificationWorkflowsPropsSchema>,
  ) {
    this.classification =
      mentionClassificationWorkflowsPropsSchema.parse(props).classification;
  }

  async activate(): Promise<void> {
    if (this.registered === null) {
      throw new MentionClassificationNotRegisteredError();
    }
    await DBOS.registerQueue(queueName, {
      workerConcurrency: 1,
      globalConcurrency: 1,
    });
    await DBOS.applySchedules([
      {
        scheduleName: mentionClassificationScheduleName,
        workflowFn: this.registered.scheduled,
        schedule: '0 */5 * * * *',
      },
    ]);
  }

  registerWorkflows(): void {
    const mention = DBOS.registerWorkflow(
      async (mentionId: string, workspaceId?: string) => {
        if (workspaceId === undefined) {
          return;
        }
        const now = new Date(await DBOS.now());
        const judged = await DBOS.runStep(
          () => this.classification.judge({ mentionId, workspaceId, now }),
          { name: 'mentionJudge', retriesAllowed: false },
        );
        if (judged === null) {
          return;
        }
        await DBOS.runStep(
          () =>
            this.classification.settle({
              mentionId,
              workspaceId,
              judged,
              now,
            }),
          { name: 'mentionSettle' },
        );
      },
      { name: 'mentionClassify' },
    );

    this.registered = {
      mention,
      scheduled: DBOS.registerWorkflow(
        async (firedAt: Date) => {
          const pending = await DBOS.runStep(
            () => this.classification.pending({ now: firedAt }),
            { name: 'mentionPending' },
          );
          for (const { mentionId, workspaceId } of pending) {
            await DBOS.startWorkflow(mention, {
              queueName,
              enqueueOptions: {
                deduplicationID: `mention-classify-${mentionId}`,
              },
              duplicationPolicy: 'return-existing',
            })(mentionId, workspaceId);
          }
        },
        { name: 'mentionClassifyScheduled' },
      ),
    };
  }
}
