import { z } from 'zod';
import { jsonTextSchema } from '#lib/api/mission-control-endpoint.ts';
import {
  type PushNotification,
  pushNotificationSchema,
} from '#lib/push/push-contracts.ts';
import type { PushWorkerScope } from '#lib/push/push-worker-scope.ts';
import { workspaceQuery } from '#lib/workspaces/workspace-query.ts';

export const pushNotificationWorkerPropsSchema = z.object({
  scope: z.custom<PushWorkerScope>(
    (value) => value instanceof Object && 'registration' in value,
  ),
});

export type PushNotificationWorkerProps = z.input<
  typeof pushNotificationWorkerPropsSchema
>;

const clickedNotificationSchema = z.object({ url: z.string() });

/** Shows a notification for each push Mission Control sends (a generic one when the push carries nothing readable, since the browser requires every push to be shown) and takes a click on one to the item's page (a generic one to the Needs you panel): an open Dash window, one already on that page first, is focused and always navigated to the full URL (even when already there, so the page reads the link afresh), otherwise a new one opens. Pages are never cached. */
export interface PushNotificationWorker {
  listen(): void;
}

export class ServicePushNotificationWorker implements PushNotificationWorker {
  private readonly scope: PushWorkerScope;

  constructor(props: PushNotificationWorkerProps) {
    this.scope = pushNotificationWorkerPropsSchema.parse(props).scope;
  }

  listen(): void {
    this.scope.addEventListener('install', () => {
      void this.scope.skipWaiting();
    });
    this.scope.addEventListener('activate', (event) => {
      event.waitUntil(this.scope.clients.claim());
    });
    this.scope.addEventListener('push', (event) => {
      event.waitUntil(this.show(event.data?.text() ?? ''));
    });
    this.scope.addEventListener('notificationclick', (event) => {
      event.notification.close();
      const clicked = clickedNotificationSchema.safeParse(
        event.notification.data,
      );
      event.waitUntil(
        this.openDash(clicked.success ? clicked.data.url : this.homeUrl()),
      );
    });
  }

  private async show(payload: string): Promise<void> {
    const notification = jsonTextSchema
      .pipe(pushNotificationSchema)
      .safeParse(payload);
    const shown: PushNotification = notification.success
      ? notification.data
      : {
          title: 'Dash',
          body: 'Something needs you',
          url: this.homeUrl(),
        };

    const options: Parameters<
      PushWorkerScope['registration']['showNotification']
    >[1] = {
      body: shown.body,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      data: { url: shown.url },
    };
    if (shown.image !== undefined) {
      options.image = shown.image;
    }
    await this.scope.registration.showNotification(shown.title, options);
  }

  private async openDash(url: string): Promise<void> {
    const windows = await this.scope.clients.matchAll({
      type: 'window',
      includeUncontrolled: true,
    });
    const page = this.pageOf(url);
    const open =
      windows.find((client) => this.pageOf(client.url) === page) ?? windows[0];

    if (open === undefined) {
      await this.scope.clients.openWindow(url);
      return;
    }
    await open.focus();
    await open.navigate(url).catch(() => this.scope.clients.openWindow(url));
  }

  /** The address without the workspace it names, which a window drops once it has opened it. */
  private pageOf(url: string): string {
    const address = new URL(url, this.scope.location.origin);
    return `${address.origin}${workspaceQuery.pathWithout(address)}${address.hash}`;
  }

  private homeUrl(): string {
    return `${this.scope.location.origin}/?needsYou=open`;
  }
}
