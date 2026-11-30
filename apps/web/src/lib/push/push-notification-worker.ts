import { z } from 'zod';
import { jsonTextSchema } from '#lib/api/mission-control-endpoint.ts';
import { pushNotificationSchema } from '#lib/push/push-contracts.ts';

/** What the worker needs of an event: a way to keep the worker alive until its work is done. */
export interface PushWorkerEvent {
  waitUntil(work: Promise<unknown>): void;
}

export interface PushWorkerPushEvent extends PushWorkerEvent {
  data: { text(): string } | null;
}

export interface PushWorkerClickEvent extends PushWorkerEvent {
  notification: { close(): void; data: unknown };
}

/** A Dash window as the worker can reach it. */
export interface PushWorkerWindow {
  url: string;
}

/** An open Dash window the worker can bring forward and move to another page. */
export interface PushWorkerOpenWindow extends PushWorkerWindow {
  focus(): Promise<PushWorkerWindow>;
  navigate(url: string): Promise<PushWorkerWindow | null>;
}

export interface PushWorkerEvents {
  install: PushWorkerEvent;
  activate: PushWorkerEvent;
  push: PushWorkerPushEvent;
  notificationclick: PushWorkerClickEvent;
}

/** The part of a service worker's global scope the worker uses, so it needs no worker typings in the page's program. */
export interface PushWorkerScope {
  location: { origin: string };
  skipWaiting(): Promise<void>;
  registration: {
    showNotification(
      title: string,
      options: {
        body: string;
        icon: string;
        badge: string;
        data: { url: string };
      },
    ): Promise<void>;
  };
  clients: {
    claim(): Promise<void>;
    matchAll(options: {
      type: 'window';
      includeUncontrolled: boolean;
    }): Promise<readonly PushWorkerOpenWindow[]>;
    openWindow(url: string): Promise<PushWorkerWindow | null>;
  };
  addEventListener<K extends keyof PushWorkerEvents>(
    type: K,
    listener: (event: PushWorkerEvents[K]) => void,
  ): void;
}

export const pushNotificationWorkerPropsSchema = z.object({
  scope: z.custom<PushWorkerScope>(
    (value) => value instanceof Object && 'registration' in value,
  ),
});

export type PushNotificationWorkerProps = z.input<
  typeof pushNotificationWorkerPropsSchema
>;

const clickedNotificationSchema = z.object({ url: z.string() });

/** Shows a notification for each push Mission Control sends and takes a click on one to the item's page: an open Dash window is focused and moved there, otherwise a new one opens. Pages are never cached. */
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
    if (!notification.success) return;

    await this.scope.registration.showNotification(notification.data.title, {
      body: notification.data.body,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      data: { url: notification.data.url },
    });
  }

  private async openDash(url: string): Promise<void> {
    const windows = await this.scope.clients.matchAll({
      type: 'window',
      includeUncontrolled: true,
    });
    const open = windows.find((client) => client.url === url) ?? windows[0];

    if (open === undefined) {
      await this.scope.clients.openWindow(url);
      return;
    }
    await open.focus();
    if (open.url !== url) {
      await open.navigate(url).catch(() => this.scope.clients.openWindow(url));
    }
  }

  private homeUrl(): string {
    return this.scope.location.origin;
  }
}
