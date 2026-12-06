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
        image?: string;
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
