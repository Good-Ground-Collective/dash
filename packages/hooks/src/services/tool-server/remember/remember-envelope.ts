/** A `mission.*` envelope ready for the outbox, with its id, which is the note's id. */
export interface RememberEnvelope {
  id: string;
}
