import { randomUUID } from 'node:crypto';
import { open, readdir, rename, rm, unlink } from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

import { HooksConfig } from '#src/config/hooks-config.js';
import { PendingFileNames } from '#src/services/permission-router/pending/pending-file-names.js';
import { PendingFolder } from '#src/services/permission-router/pending/pending-folder.js';
import { PermissionAskSweep } from '#src/services/permission-router/pending/permission-ask-sweep.js';

const notificationAbsorptionPropsSchema = z.object({
  config: z.instanceof(HooksConfig),
});

export type NotificationAbsorptionProps = z.input<
  typeof notificationAbsorptionPropsSchema
>;

/**
 * Decides which `permission_prompt` notification a routed ask stands in for. Claude Code sends the
 * notification some seconds after a permission dialog appears; the routed ask has already opened
 * the Needs you item, so a heartbeat as well would push the one prompt twice. Each live ask
 * absorbs at most one notification, so a second prompt pending beside it, one nothing routed to
 * Dash, is still reported. A notification that names an agent can only be absorbed by an ask for
 * that agent; one that names none can be absorbed by any ask that has not absorbed one yet. An ask
 * that goes back to the terminal before its notification comes leaves a credit that absorbs the
 * notification when it does; a credit is dropped when the session's next `PermissionRequest`
 * comes, or when it is old.
 */
export class NotificationAbsorption {
  private readonly config: HooksConfig;

  constructor(props: NotificationAbsorptionProps) {
    this.config = notificationAbsorptionPropsSchema.parse(props).config;
  }

  /** True when a live ask, or else a credit, takes this notification, which then writes no heartbeat. */
  async absorbs(props: {
    sessionId: string;
    agentId: string | undefined;
  }): Promise<boolean> {
    const directory = this.directory(props.sessionId);
    const { asks, credits } = await PermissionAskSweep.scan(directory);
    const fits = (agentId: string | undefined) =>
      props.agentId === undefined || agentId === props.agentId;

    for (const ask of asks.filter(
      (one) => !one.absorbed && fits(one.agentId),
    )) {
      if (
        await NotificationAbsorption.createOnce(
          path.join(
            directory,
            `${ask.questionId}${PendingFileNames.ABSORBED_SUFFIX}`,
          ),
        )
      ) {
        return true;
      }
    }
    for (const credit of credits.filter((one) => fits(one.agentId))) {
      if (
        await NotificationAbsorption.removeOnce(
          path.join(directory, credit.name),
        )
      ) {
        return true;
      }
    }

    return false;
  }

  /** Whether a notification has yielded to this ask already. */
  async hasAbsorbed(props: {
    sessionId: string;
    questionId: string;
  }): Promise<boolean> {
    return (
      await readdir(this.directory(props.sessionId)).catch((): string[] => [])
    ).includes(`${props.questionId}${PendingFileNames.ABSORBED_SUFFIX}`);
  }

  /** Leaves a credit for the notification of an ask that went back to the terminal, unless one has yielded to it already. */
  async leaveCredit(props: {
    sessionId: string;
    questionId: string;
    agentId: string | undefined;
  }): Promise<void> {
    if (await this.hasAbsorbed(props)) {
      return;
    }

    const directory = this.directory(props.sessionId);
    const target = path.join(
      directory,
      `${props.questionId}${PendingFileNames.CREDIT_SUFFIX}`,
    );
    const temporary = `${target}.${randomUUID()}.tmp`;

    await PendingFolder.write({
      directory,
      file: temporary,
      content: JSON.stringify({ agentId: props.agentId }),
    });
    await rename(temporary, target);
  }

  /** Drops the credit an ask left, such as when no heartbeat was written after all. */
  async dropCredit(props: {
    sessionId: string;
    questionId: string;
  }): Promise<void> {
    await rm(
      path.join(
        this.directory(props.sessionId),
        `${props.questionId}${PendingFileNames.CREDIT_SUFFIX}`,
      ),
      { force: true },
    );
  }

  /** Drops every credit in the session, as a new `PermissionRequest` does. */
  async clearCredits(sessionId: string): Promise<void> {
    const directory = this.directory(sessionId);
    const names = await readdir(directory).catch(() => []);

    await Promise.all(
      names
        .filter((name) => name.endsWith(PendingFileNames.CREDIT_SUFFIX))
        .map(async (name) =>
          rm(path.join(directory, name), { force: true }).catch(
            () => undefined,
          ),
        ),
    );
    await PermissionAskSweep.removeIfEmpty(directory);
  }

  private directory(sessionId: string): string {
    return PendingFolder.sessionDirectory(this.config, sessionId);
  }

  /** Creates the file only if it is not there, so of two hooks racing for it one wins. */
  private static async createOnce(file: string): Promise<boolean> {
    try {
      const handle = await open(file, 'wx', 0o600);
      await handle.close();
      return true;
    } catch {
      return false;
    }
  }

  /** Removes the file only if it is there, so of two hooks racing for it one wins. */
  private static async removeOnce(file: string): Promise<boolean> {
    try {
      await unlink(file);
      return true;
    } catch {
      return false;
    }
  }
}
