import { studioId } from '#src/briefing/__tests__/support/stocked/stocked-world.ts';

/** Secrets and personal data the stocked world holds that no snapshot may carry. */
export const forbiddenInSnapshot = [
  /dash_live_/,
  /dash_dev_/,
  /sealed/i,
  /svc-/,
  /service\.invalid/,
  /@/,
  /heartbeat:write/,
  /telemetry:write/,
  /secret-option-description/,
  /\/Users\/ada/,
  /sha\d/,
  /headSha/,
  /connectionId/,
  new RegExp(studioId),
  new RegExp('10000000-0000-4000-8000-000000000001'),
];
