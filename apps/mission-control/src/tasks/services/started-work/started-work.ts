/** A person sees and acts on only the research threads and tasks they started in their workspace. Every such check goes through here. */
export class StartedWork {
  /** `work` when the person started it, else `null`, as when there is none. */
  static by<Work extends { ownerUserId: string }>(
    ownerUserId: string,
    work: Work | null,
  ): Work | null {
    return work?.ownerUserId === ownerUserId ? work : null;
  }

  /** The ones the person started, in the order given. */
  static allBy<Work extends { ownerUserId: string }>(
    ownerUserId: string,
    works: readonly Work[],
  ): Work[] {
    return works.filter((work) => work.ownerUserId === ownerUserId);
  }
}
