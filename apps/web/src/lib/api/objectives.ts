import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlEndpoint } from '#lib/api/mission-control-endpoint.ts';
import {
  type Objectives,
  type ObjectivesFilter,
  objectivesFilterSchema,
  type ObjectiveStatus,
  objectivesSchema,
  type OrphanedObjective,
  orphanedObjectivesSchema,
  type OrphanResolution,
  type OrphanResolved,
  orphanResolutionSchema,
  orphanResolvedSchema,
  type Overlay,
  type OverlayChanges,
  overlayChangesSchema,
  overlaySchema,
} from '#lib/api/objectives-contracts.ts';
import {
  type ObjectiveActivity,
  objectiveActivitySchema,
} from '#lib/api/objective-activity/objective-activity-contracts.ts';
import {
  type ObjectiveDetail,
  objectiveDetailSchema,
} from '#lib/api/objective-detail/objective-detail-contracts.ts';
import {
  type ObjectiveNote,
  type ObjectiveNoteChanges,
  objectiveNoteChangesSchema,
  objectiveNoteSchema,
  type ObjectiveNotes,
  objectiveNotesSchema,
} from '#lib/api/objective-notes/objective-notes-contracts.ts';
import {
  type MissionStopRequested,
  missionStopRequestedSchema,
  type ObjectiveMissionReport,
  objectiveMissionResponseSchema,
} from '#lib/api/objective-missions/objective-mission-contracts.ts';

export const httpObjectivesPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
  timeoutMs: z
    .number()
    .int()
    .positive()
    .default(5000)
    .describe(
      'Objectives are read from what Mission Control stored, so they never wait on the tracker.',
    ),
});

export type HttpObjectivesProps = z.input<typeof httpObjectivesPropsSchema>;

/** The signed-in person's initiatives and epics, and the overlay Dash keeps beside them. Failures are `MissionControlError`s. */
export interface ObjectivesClient {
  list(props: { statuses: readonly ObjectiveStatus[] }): Promise<Objectives>;
  /** Rejects with code `TRACKER_OWNS_FIELD` (409) when the tracker already sets a field, `OBJECTIVE_NOT_FOUND` (404) for an id outside the person's connections. */
  editOverlay(props: { id: string; changes: OverlayChanges }): Promise<Overlay>;
  /** The latest mission snapshot over an objective, `null` when none has reported. */
  mission(props: { id: string }): Promise<ObjectiveMissionReport | null>;
  /** What the person's agents published for an objective's tickets and wait on them for. Rejects with code `OBJECTIVE_NOT_FOUND` (404) for an id outside the person's connections. */
  activity(props: { id: string }): Promise<ObjectiveActivity>;
  /** The description and Engineer of an objective. Rejects with code `OBJECTIVE_NOT_FOUND` (404) for an id outside the person's connections. */
  detail(props: { id: string }): Promise<ObjectiveDetail>;
  /**
   * The notes agents and the owner wrote for an epic or initiative, newest first. Rejects with code
   * `OBJECTIVE_NOT_FOUND` (404) for an id outside the person's connections.
   */
  notes(props: { id: string }): Promise<ObjectiveNotes>;
  /**
   * Records that the owner has seen the notes Mission Control read at `readAt`, so none of those is
   * new on the next read; a note received after `readAt` stays new.
   */
  markNotesSeen(props: { id: string; readAt: string }): Promise<void>;
  /**
   * Changes the fields of one note. Rejects with code `MISSION_NOTE_NOT_FOUND` (404) for a note
   * that is not the person's, `MISSION_NOTE_EDIT_INVALID` (400) for a change its kind does not
   * take.
   */
  editNote(props: {
    id: string;
    noteId: string;
    changes: ObjectiveNoteChanges;
  }): Promise<ObjectiveNote>;
  /** Removes one note, so no agent recalls it again. */
  deleteNote(props: { id: string; noteId: string }): Promise<void>;
  /** Asks Mission Control to queue a stop for the mission's session. Rejects with code `MISSION_NOT_FOUND` (404) when no mission has reported, `MISSION_COMPLETE` (409) once every ticket is done. */
  stopMission(props: { id: string }): Promise<MissionStopRequested>;
  /** The filter the person last chose on /objectives, empty for a person who never chose. */
  filter(): Promise<ObjectivesFilter>;
  /** Stores the person's filter as the one /objectives opens on. */
  saveFilter(props: { filter: ObjectivesFilter }): Promise<ObjectivesFilter>;
  /** The overlays whose initiative or epic left the person's trackers, newest first. */
  listOrphans(): Promise<OrphanedObjective[]>;
  /** Rejects with code `ORPHAN_NOT_FOUND` (404), `OBJECTIVE_NOT_FOUND` (404) for a move target outside the person's connections, `TARGET_HAS_OVERLAY` (409) for a target with settings of its own. */
  resolveOrphan(props: {
    nodeId: string;
    resolution: OrphanResolution;
  }): Promise<OrphanResolved>;
}

/**
 * Calls Mission Control's `GET /objectives`, `PATCH /objectives/:id/overlay`, `GET
 * /objectives/:id/activity`, `GET /objectives/:id/detail`, the `/objectives/:id/notes` routes,
 * `/objectives/settings` and the orphan routes with credentials, from the web server.
 */
export class HttpObjectives implements ObjectivesClient {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;

  constructor(props: HttpObjectivesProps) {
    const valid = httpObjectivesPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
    this.timeoutMs = valid.timeoutMs;
  }

  async list(props: {
    statuses: readonly ObjectiveStatus[];
  }): Promise<Objectives> {
    const path = 'objectives';
    const url = this.endpoint.url(path);
    url.searchParams.set('status', props.statuses.join(','));
    const response = await this.fetcher(url, {
      credentials: 'include',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    return this.endpoint.read({ path, response, schema: objectivesSchema });
  }

  async editOverlay(props: {
    id: string;
    changes: OverlayChanges;
  }): Promise<Overlay> {
    const path = `objectives/${encodeURIComponent(props.id)}/overlay`;
    const response = await this.fetcher(this.endpoint.url(path), {
      method: 'PATCH',
      credentials: 'include',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
      },
      body: JSON.stringify(overlayChangesSchema.parse(props.changes)),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    return this.endpoint.read({ path, response, schema: overlaySchema });
  }

  async mission(props: { id: string }): Promise<ObjectiveMissionReport | null> {
    const path = `objectives/${encodeURIComponent(props.id)}/mission`;
    const response = await this.fetcher(this.endpoint.url(path), {
      credentials: 'include',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    const { mission } = await this.endpoint.read({
      path,
      response,
      schema: objectiveMissionResponseSchema,
    });
    return mission;
  }

  async activity(props: { id: string }): Promise<ObjectiveActivity> {
    const path = `objectives/${encodeURIComponent(props.id)}/activity`;
    const response = await this.fetcher(this.endpoint.url(path), {
      credentials: 'include',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    return this.endpoint.read({
      path,
      response,
      schema: objectiveActivitySchema,
    });
  }

  async detail(props: { id: string }): Promise<ObjectiveDetail> {
    const path = `objectives/${encodeURIComponent(props.id)}/detail`;
    const response = await this.fetcher(this.endpoint.url(path), {
      credentials: 'include',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    return this.endpoint.read({
      path,
      response,
      schema: objectiveDetailSchema,
    });
  }

  async notes(props: { id: string }): Promise<ObjectiveNotes> {
    const path = `objectives/${encodeURIComponent(props.id)}/notes`;
    const response = await this.fetcher(this.endpoint.url(path), {
      credentials: 'include',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    return this.endpoint.read({
      path,
      response,
      schema: objectiveNotesSchema,
    });
  }

  async markNotesSeen(props: { id: string; readAt: string }): Promise<void> {
    const path = `objectives/${encodeURIComponent(props.id)}/notes/seen`;
    const response = await this.fetcher(this.endpoint.url(path), {
      method: 'POST',
      credentials: 'include',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ readAt: props.readAt }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    await this.endpoint.readNoContent({ path, response });
  }

  async editNote(props: {
    id: string;
    noteId: string;
    changes: ObjectiveNoteChanges;
  }): Promise<ObjectiveNote> {
    const path = `objectives/${encodeURIComponent(props.id)}/notes/${encodeURIComponent(props.noteId)}`;
    const response = await this.fetcher(this.endpoint.url(path), {
      method: 'PATCH',
      credentials: 'include',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
      },
      body: JSON.stringify(objectiveNoteChangesSchema.parse(props.changes)),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    return this.endpoint.read({ path, response, schema: objectiveNoteSchema });
  }

  async deleteNote(props: { id: string; noteId: string }): Promise<void> {
    const path = `objectives/${encodeURIComponent(props.id)}/notes/${encodeURIComponent(props.noteId)}`;
    const response = await this.fetcher(this.endpoint.url(path), {
      method: 'DELETE',
      credentials: 'include',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    await this.endpoint.readNoContent({ path, response });
  }

  async stopMission(props: { id: string }): Promise<MissionStopRequested> {
    const path = `objectives/${encodeURIComponent(props.id)}/mission/stop`;
    const response = await this.fetcher(this.endpoint.url(path), {
      method: 'POST',
      credentials: 'include',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    return this.endpoint.read({
      path,
      response,
      schema: missionStopRequestedSchema,
    });
  }

  async filter(): Promise<ObjectivesFilter> {
    const path = 'objectives/settings';
    const response = await this.fetcher(this.endpoint.url(path), {
      credentials: 'include',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    return this.endpoint.read({
      path,
      response,
      schema: objectivesFilterSchema,
    });
  }

  async saveFilter(props: {
    filter: ObjectivesFilter;
  }): Promise<ObjectivesFilter> {
    const path = 'objectives/settings';
    const response = await this.fetcher(this.endpoint.url(path), {
      method: 'PUT',
      credentials: 'include',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
      },
      body: JSON.stringify(objectivesFilterSchema.parse(props.filter)),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    return this.endpoint.read({
      path,
      response,
      schema: objectivesFilterSchema,
    });
  }

  async listOrphans(): Promise<OrphanedObjective[]> {
    const path = 'objectives/orphans';
    const response = await this.fetcher(this.endpoint.url(path), {
      credentials: 'include',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    const { orphans } = await this.endpoint.read({
      path,
      response,
      schema: orphanedObjectivesSchema,
    });
    return orphans;
  }

  async resolveOrphan(props: {
    nodeId: string;
    resolution: OrphanResolution;
  }): Promise<OrphanResolved> {
    const path = `objectives/orphans/${encodeURIComponent(props.nodeId)}/resolve`;
    const response = await this.fetcher(this.endpoint.url(path), {
      method: 'POST',
      credentials: 'include',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
      },
      body: JSON.stringify(orphanResolutionSchema.parse(props.resolution)),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    return this.endpoint.read({ path, response, schema: orphanResolvedSchema });
  }
}
