export interface StubBench {
  benchId: string;
  name: string;
  online: boolean;
  allowed: boolean;
  ready: boolean;
  reason: string | null;
  chat: boolean;
}

export const studioMacId = '30000000-0000-4000-8000-000000000001';
export const atticId = '30000000-0000-4000-8000-000000000002';
export const oldLinuxId = '30000000-0000-4000-8000-000000000003';
export const deskId = '30000000-0000-4000-8000-000000000004';

/** The benches the stub's one person owns: one that can run tasks and chats, one offline, one never paired for tasks and one that is not ready. */
export class StubTaskBenches {
  static seed(): StubBench[] {
    return [
      {
        benchId: studioMacId,
        name: 'Studio Mac',
        online: true,
        allowed: true,
        ready: true,
        reason: null,
        chat: true,
      },
      {
        benchId: atticId,
        name: 'Attic',
        online: false,
        allowed: true,
        ready: true,
        reason: null,
        chat: false,
      },
      {
        benchId: oldLinuxId,
        name: 'Old Linux',
        online: true,
        allowed: false,
        ready: false,
        reason: 'Paired without the task permission',
        chat: false,
      },
      {
        benchId: deskId,
        name: 'Desk',
        online: true,
        allowed: true,
        ready: false,
        reason: 'Node is missing',
        chat: false,
      },
    ];
  }
}
