import {
  item,
  withItem,
  withPayload,
  withStatus,
} from '#src/messages/mission/__tests__/support/status-messages.js';

/** Each text field of a snapshot with its longest accepted length, and a builder for a message carrying one value in that field. */
export const textLimitCases = [
  {
    field: 'scope.id',
    limit: 200,
    build: (text: string) => withPayload({ scope: { kind: 'epic', id: text } }),
  },
  {
    field: 'ticket.id',
    limit: 200,
    build: (text: string) => withItem({ ticket: { ...item.ticket, id: text } }),
  },
  {
    field: 'ticket.epicId',
    limit: 200,
    build: (text: string) =>
      withItem({ ticket: { ...item.ticket, epicId: text } }),
  },
  {
    field: 'epicInFlight',
    limit: 200,
    build: (text: string) => withStatus({ epicInFlight: text }),
  },
  {
    field: 'cycles[][]',
    limit: 200,
    build: (text: string) => withStatus({ cycles: [[text]] }),
  },
  {
    field: 'action',
    limit: 64,
    build: (text: string) => withItem({ action: text }),
  },
  {
    field: 'next[]',
    limit: 64,
    build: (text: string) => withStatus({ next: [text] }),
  },
  {
    field: 'ticket.title',
    limit: 500,
    build: (text: string) =>
      withItem({ ticket: { ...item.ticket, title: text } }),
  },
  {
    field: 'reasons[].code',
    limit: 64,
    build: (text: string) =>
      withItem({ reasons: [{ code: text, detail: '' }] }),
  },
  {
    field: 'reasons[].detail',
    limit: 200,
    build: (text: string) =>
      withItem({ reasons: [{ code: 'x', detail: text }] }),
  },
  {
    field: 'warnings[]',
    limit: 500,
    build: (text: string) => withStatus({ warnings: [text] }),
  },
  {
    field: 'sessionId',
    limit: 256,
    build: (text: string) => withPayload({ sessionId: text }),
  },
];
