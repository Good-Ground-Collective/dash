import type { MissionItem } from '#lib/api/objective-missions/objective-mission-contracts.ts';
import type { AgentTone } from '#lib/agents/agent-wording.ts';
import type { ChipTone } from '#lib/objectives/chip-tones.ts';
import type {
  MissionBucketKey,
  MissionWaveStanding,
} from '#lib/objectives/mission/mission-wording.ts';

/** A mission item with the bucket the status listed it in. */
export interface BucketedItem {
  bucket: MissionBucketKey;
  item: MissionItem;
}

export type MissionTicketState =
  'building' | 'inReview' | 'blocked' | 'ready' | 'awaitingYou' | 'done';

/** A ticket of a wave and where it stands. */
export interface MissionWaveTicket {
  /** The ticket's id as flight-rules wrote it. */
  id: string;
  reference: string;
  title: string;
  state: MissionTicketState;
  label: string;
  tone: AgentTone;
}

/** One wave of the epic: the tickets that can run together once the wave before it is done. */
export interface MissionWave {
  /** Null for the Done group, which holds finished tickets whose planned wave is unknown. */
  number: number | null;
  title: string;
  standing: MissionWaveStanding;
  /** The words of the card's pill. */
  label: string;
  tone: AgentTone;
  total: number;
  done: number;
  tickets: MissionWaveTicket[];
}

export type MissionEpicState = 'done' | 'now' | 'next' | 'later';

/**
 * One epic of an initiative mission, as the Epic order lists it. Only the Now epic carries waves,
 * and its label names the current one.
 */
export interface MissionEpicRow {
  /** Unique among the rows: the epic's objective id, or `unlisted:` and its key for an epic Dash doesn't list. */
  id: string;
  key: string;
  reference: string;
  title: string | null;
  /** The epic's Objective page, or null for an epic Dash doesn't know. */
  href: string | null;
  state: MissionEpicState;
  label: string;
  tone: ChipTone;
  done: number;
  total: number;
  detail: string;
  waves: MissionWave[];
}

/** How many tickets sit in one bucket. */
export interface MissionBucket {
  key: MissionBucketKey;
  label: string;
  count: number;
  tone: AgentTone;
}

/** A ticket that is waiting on the viewer. */
export interface MissionWaiting {
  /** The ticket's id as flight-rules wrote it, which stays unique when two repositories share a number. */
  id: string;
  reference: string;
  title: string;
  /** Why the ticket waits, in words: one per reason flight-rules reported. */
  reasons: string[];
}

/** One thing the orchestrator will do by itself, and the tickets it will do it to. */
export interface MissionNextAction {
  action: string;
  label: string;
  items: { key: string; text: string; title: string }[];
}

/** An item whose action Dash has no word for: shown with the action as flight-rules wrote it, and counted as neither the agent's work nor yours. */
export interface MissionUnlistedItem {
  /** The ticket's id as flight-rules wrote it. */
  id: string;
  reference: string;
  title: string;
  action: string;
  pullReference: string | null;
}

/** A pull request and where it stands under the merge policy. */
export interface MissionPullRow {
  key: string;
  number: number;
  reference: string;
  href: string | null;
  ticketReference: string;
  ticketTitle: string;
  bucket: MissionBucketKey;
  verdict: string;
  verdictTone: AgentTone;
  reasons: { word: string; detail: string }[];
  pullState: string | null;
}
