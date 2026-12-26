import { DBOS } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';
import {
  RepositoryDeliveryTargetLister,
  type DeliveryTargetLister,
} from '#src/push/services/delivery-target-lister/delivery-target-lister.ts';
import type { PushNotification } from '#src/push/contracts/push-notification.ts';
import {
  pushTargetsSchema,
  type ApnsPushTarget,
  type PushTarget,
} from '#src/push/contracts/push-target.ts';
import { PushDeliveryNotRegisteredError } from '#src/push/errors.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import type { ApnsRegistrationRepository } from '#src/push/repositories/apns-registrations/apns-registration-repository.ts';
import type { PushSubscriptionRepository } from '#src/push/repositories/push-subscriptions/push-subscription-repository.ts';
import type { ApnsSender } from '#src/push/services/push-sender/apns-sender.ts';
import type {
  PushOutcome,
  PushSender,
} from '#src/push/services/push-sender/push-sender.ts';

const queueName = 'push-delivery';
const deliverWorkflowName = 'pushDeliver';
const clearWorkflowName = 'pushClear';

const sendStepOptions = {
  name: 'pushSend',
  retriesAllowed: true,
  maxAttempts: 3,
  intervalSeconds: 2,
  backoffRate: 2,
};

const apnsSendStepOptions = { ...sendStepOptions, name: 'apnsSend' };
const apnsClearStepOptions = { ...sendStepOptions, name: 'apnsClear' };

const pushDeliveryWorkflowsPropsSchema = z.object({
  subscriptions: z.custom<PushSubscriptionRepository>(),
  apnsRegistrations: z.custom<ApnsRegistrationRepository>(),
  webPushSender: z.custom<PushSender>().nullable(),
  apnsSender: z.custom<ApnsSender>().nullable(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
});

type StartOptions = NonNullable<Parameters<typeof DBOS.startWorkflow>[1]>;

type DeliverWorkflow = (
  userId: string,
  notification: PushNotification,
  workspaceId?: string,
) => Promise<void>;

type ClearWorkflow = (userId: string, collapseIds: string[]) => Promise<void>;

export interface PushDeliveryWorkflows extends WorkflowModule {
  /** Queues a notification to every browser and iPhone the person registered, sent only if they are a member of `workspaceId` when it goes out. A push for the same `questionId` is queued once, however often it is asked for, and it is queued even when a push for its item already went out. Without a `questionId`, a push for the same non-null `itemId` is queued once. */
  deliver(props: {
    userId: string;
    workspaceId: string;
    notification: PushNotification;
    itemId: string | null;
    questionId?: string;
  }): Promise<void>;
  /** Queues a silent push that has the person's iPhones remove the delivered notifications with these collapse ids. Best effort, and only to APNs targets: with no APNs sender nothing is queued. A clear with the same `key` is queued once. */
  clear(props: {
    userId: string;
    collapseIds: string[];
    key: string;
  }): Promise<void>;
}

/**
 * Durable push delivery to a person's browsers (Web Push subscriptions) and iPhones (APNs
 * registrations). A notification is queued as a workflow, so a Mission Control restart resumes it
 * at the device it had reached instead of losing it. The workflow reads the person's targets once,
 * for each kind that has a sender, then sends to each in a step of its own: a device whose push
 * service keeps failing is logged and skipped after three attempts and never holds up the others,
 * a push service that refuses the notification for good is logged and not retried, and a
 * subscription or registration the push service reports gone is deleted. Before reading the
 * targets it checks, in a step of its own, that the person is still in the item's workspace. A
 * workflow queued without a workspace runs no such step.
 */
export class DbosPushDeliveryWorkflows implements PushDeliveryWorkflows {
  private readonly targets: DeliveryTargetLister;
  private readonly apnsTargets: DeliveryTargetLister;
  private readonly subscriptions: PushSubscriptionRepository;
  private readonly apnsRegistrations: ApnsRegistrationRepository;
  private readonly webPushSender: PushSender | null;
  private readonly apnsSender: ApnsSender | null;
  private readonly workspaces: Pick<WorkspaceRepository, 'membership'>;
  private registered: DeliverWorkflow | null = null;
  private registeredClear: ClearWorkflow | null = null;

  constructor(props: z.input<typeof pushDeliveryWorkflowsPropsSchema>) {
    const parsed = pushDeliveryWorkflowsPropsSchema.parse(props);
    this.subscriptions = parsed.subscriptions;
    this.apnsRegistrations = parsed.apnsRegistrations;
    this.webPushSender = parsed.webPushSender;
    this.apnsSender = parsed.apnsSender;
    this.workspaces = parsed.workspaces;
    this.targets = new RepositoryDeliveryTargetLister({
      subscriptions: parsed.subscriptions,
      apnsRegistrations: parsed.apnsRegistrations,
      deliverableKinds: {
        webpush: parsed.webPushSender !== null,
        apns: parsed.apnsSender !== null,
      },
    });
    this.apnsTargets = new RepositoryDeliveryTargetLister({
      subscriptions: parsed.subscriptions,
      apnsRegistrations: parsed.apnsRegistrations,
      deliverableKinds: { webpush: false, apns: true },
    });
  }

  async activate(): Promise<void> {
    if (this.registered === null) {
      throw new PushDeliveryNotRegisteredError();
    }
    await DBOS.registerQueue(queueName, { workerConcurrency: 4 });
  }

  registerWorkflows(): void {
    this.registered = DBOS.registerWorkflow(
      async (
        userId: string,
        notification: PushNotification,
        workspaceId?: string,
      ) => this.deliverTo({ userId, notification, workspaceId }),
      { name: deliverWorkflowName },
    );
    const { apnsSender } = this;
    if (apnsSender !== null) {
      this.registeredClear = DBOS.registerWorkflow(
        async (userId: string, collapseIds: string[]) =>
          this.clearFor({ userId, collapseIds, apnsSender }),
        { name: clearWorkflowName },
      );
    }
  }

  async clear(props: {
    userId: string;
    collapseIds: string[];
    key: string;
  }): Promise<void> {
    if (this.apnsSender === null) {
      return;
    }
    if (this.registeredClear === null) {
      throw new PushDeliveryNotRegisteredError();
    }
    await DBOS.startWorkflow(this.registeredClear, {
      queueName,
      workflowID: `push-clear:${props.key}`,
    })(props.userId, props.collapseIds);
  }

  async deliver(props: {
    userId: string;
    workspaceId: string;
    notification: PushNotification;
    itemId: string | null;
    questionId?: string;
  }): Promise<void> {
    if (this.registered === null) {
      throw new PushDeliveryNotRegisteredError();
    }
    const options: StartOptions = { queueName };
    if (props.questionId !== undefined) {
      options.workflowID = `push:question:${props.questionId}`;
    } else if (props.itemId !== null) {
      options.workflowID = `push:${props.itemId}`;
    }
    await DBOS.startWorkflow(this.registered, options)(
      props.userId,
      props.notification,
      props.workspaceId,
    );
  }

  private async deliverTo(props: {
    userId: string;
    notification: PushNotification;
    workspaceId: string | undefined;
  }): Promise<void> {
    if (
      props.workspaceId !== undefined &&
      !(await this.isMember({
        userId: props.userId,
        workspaceId: props.workspaceId,
      }))
    ) {
      return;
    }
    const recorded = await DBOS.runStep(
      () => this.targets.listForUser({ userId: props.userId }),
      { name: 'pushSubscriptions' },
    );
    const targets = pushTargetsSchema.parse(recorded);

    for (const target of targets) {
      const outcome = await this.sendTo({
        target,
        notification: props.notification,
      });
      if (outcome === 'refused') {
        DBOS.logger.warn(
          `Push to ${target.kind} target ${target.id} was refused by its push service and will not be retried`,
        );
      }
      if (outcome === 'gone') {
        await this.forget(target);
      }
    }
  }

  private async isMember(props: {
    userId: string;
    workspaceId: string;
  }): Promise<boolean> {
    return DBOS.runStep(
      async () => (await this.workspaces.membership(props)) !== null,
      { name: 'pushMembership' },
    );
  }

  private async clearFor(props: {
    userId: string;
    collapseIds: string[];
    apnsSender: ApnsSender;
  }): Promise<void> {
    const recorded = await DBOS.runStep(
      () => this.apnsTargets.listForUser({ userId: props.userId }),
      { name: 'apnsClearTargets' },
    );
    const targets = pushTargetsSchema
      .parse(recorded)
      .filter((target): target is ApnsPushTarget => target.kind === 'apns');

    for (const target of targets) {
      let outcome: PushOutcome | 'failed';
      try {
        outcome = await DBOS.runStep(
          async () =>
            props.apnsSender.clear({
              registration: target,
              collapseIds: props.collapseIds,
            }),
          apnsClearStepOptions,
        );
      } catch (error) {
        DBOS.logger.warn(
          `Push clear to APNs target ${target.id} failed: ${
            error instanceof Error ? error.message : 'non-error thrown'
          }`,
        );
        outcome = 'failed';
      }
      if (outcome === 'refused') {
        DBOS.logger.warn(
          `Push clear to APNs target ${target.id} was refused by APNs and will not be retried`,
        );
      }
      if (outcome === 'gone') {
        await this.forget(target);
      }
    }
  }

  private async forget(target: PushTarget): Promise<void> {
    if (target.kind === 'apns') {
      await DBOS.runStep(
        () =>
          this.apnsRegistrations.deleteGone({
            id: target.id,
            apnsToken: target.apnsToken,
          }),
        { name: 'apnsForget' },
      );
      return;
    }
    await DBOS.runStep(() => this.subscriptions.deleteById({ id: target.id }), {
      name: 'pushForget',
    });
  }

  private async sendTo(props: {
    target: PushTarget;
    notification: PushNotification;
  }): Promise<PushOutcome | 'failed' | 'skipped'> {
    const { target, notification } = props;
    try {
      if (target.kind === 'apns') {
        return await DBOS.runStep(async () => {
          if (this.apnsSender === null) {
            DBOS.logger.warn(
              `Push to APNs target ${target.id} skipped: APNs is not configured`,
            );
            return 'skipped';
          }
          return this.apnsSender.send({ registration: target, notification });
        }, apnsSendStepOptions);
      }

      return await DBOS.runStep(async () => {
        if (this.webPushSender === null) {
          DBOS.logger.warn(
            `Push to ${target.kind} target ${target.id} skipped: Web Push is not configured`,
          );
          return 'skipped';
        }
        return this.webPushSender.send({ target, notification });
      }, sendStepOptions);
    } catch (error) {
      DBOS.logger.warn(
        `Push to ${target.kind} target ${target.id} failed: ${
          error instanceof Error ? error.message : 'non-error thrown'
        }`,
      );

      return 'failed';
    }
  }
}
