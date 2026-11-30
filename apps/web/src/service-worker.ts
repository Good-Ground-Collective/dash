/// <reference lib="webworker" />
import { ServicePushNotificationWorker } from '#lib/push/push-notification-worker.ts';

declare const self: ServiceWorkerGlobalScope;

new ServicePushNotificationWorker({ scope: self }).listen();
