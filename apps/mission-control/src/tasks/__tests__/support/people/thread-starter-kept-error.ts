/** Refuses to delete a person who started a thread, carrying the database's constraint as the cause. */
export class ThreadStarterKeptError extends Error {
  override name = 'ThreadStarterKeptError';

  constructor() {
    super('A person who started a thread cannot be deleted.', {
      cause: { constraint: 'research_thread_owner_user_id_user_id_fk' },
    });
  }
}
