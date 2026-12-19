import type { MissionNote } from '#src/services/mission-memory/mission-note.js';

export type MissionObservation = Extract<MissionNote, { kind: 'observation' }>;
