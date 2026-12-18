/** When the mission last resumed over a scope's notes and when the owner last saw them; each is null until it happens. */
export interface MissionNoteMarkRecord {
  resumedAt: Date | null;
  seenAt: Date | null;
}
