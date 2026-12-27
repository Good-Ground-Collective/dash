import { z } from 'zod';

import { maxFollowedProjects } from '#src/contracts/followable-projects/followable-projects-records.ts';
import { readBudgetFields } from '#src/contracts/read-budget/read-budget-report.ts';
import {
  epicSchema,
  initiativeSchema,
  ticketSchema,
} from '#src/contracts/work-item.ts';

export const trackerOwnerFieldsSchema = z.object({
  priorityField: z
    .string()
    .min(1)
    .optional()
    .describe('The name of the field a ticket’s priority is read from.'),
  dueDateField: z
    .string()
    .min(1)
    .optional()
    .describe('The name of the field a ticket’s due date is read from.'),
});

export const trackerQuerySchema = z.object({
  installationId: z.string().min(1),
  account: z.object({
    login: z
      .string()
      .min(1)
      .describe('The account handle as the provider shows it.'),
    kind: z.enum(['organization', 'user']),
  }),
  projectsToken: z
    .string()
    .min(1)
    .optional()
    .describe(
      'A personal token that reads the Projects a personal account owns. Without one, such an account is unreadable.',
    ),
  projectIds: z
    .array(z.string().min(1))
    .max(maxFollowedProjects)
    .optional()
    .describe(
      'The provider’s node ids of the Projects to read, and no others. A provider that reads only what is followed reads nothing for an empty list.',
    ),
  fieldMapping: z
    .record(z.string().min(1), trackerOwnerFieldsSchema)
    .optional()
    .describe(
      'The fields tickets take priority and due date from, by the login that owns the Project, ignoring case. A login that isn’t listed has none mapped.',
    ),
});

export const ticketActivityKindSchema = z.enum([
  'ticket_closed',
  'pull_request_merged',
  'commented',
]);

/** Something that happened on a ticket, for an epic's latest update. Providers report at most the newest of each kind. */
export const ticketActivitySchema = z.object({
  ticketId: z.string().min(1),
  kind: ticketActivityKindSchema,
  occurredAt: z.iso.datetime({ offset: true }),
  actor: z
    .string()
    .min(1)
    .nullable()
    .describe('Who did it, when the provider says.'),
  url: z.url().describe('Opens the comment, pull request or ticket.'),
});

/** What one installation's tracker shows. Every list is capped, so a large tracker reads in a bounded number of calls. */
export const trackerSnapshotSchema = z.object({
  initiatives: z.array(initiativeSchema),
  epics: z
    .array(epicSchema)
    .describe('Epics inside the initiatives read, each listed once.'),
  tickets: z.array(ticketSchema).describe('The tickets of the epics read.'),
  activity: z.array(ticketActivitySchema),
  truncated: z.boolean().describe('True when a cap cut a list short.'),
  droppedKeys: z
    .array(z.string().min(1))
    .optional()
    .describe(
      'Followed keys the provider says do not exist or cannot be seen, which the read skipped. Only trackers that read followed keys report them.',
    ),
  scopeNames: z
    .record(z.string(), z.string().min(1))
    .optional()
    .describe(
      'The name the tracker gives each scope its items follow, by scope key. Absent from a tracker whose scopes are already named by their keys.',
    ),
  ...readBudgetFields,
});

export type TrackerOwnerFields = z.infer<typeof trackerOwnerFieldsSchema>;
export type TrackerQuery = z.infer<typeof trackerQuerySchema>;
export type TicketActivityKind = z.infer<typeof ticketActivityKindSchema>;
export type TicketActivity = z.infer<typeof ticketActivitySchema>;
export type TrackerSnapshot = z.infer<typeof trackerSnapshotSchema>;
