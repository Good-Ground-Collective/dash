/** The groups a full e2e run takes one after another, so that only one group's servers are up at a time. */
export class E2eGroups {
  /**
   * The most projects in one group. A project's web server and stub hold up
   * to about 130 MB by the end of a run, so a group stays under 4 GB.
   */
  static readonly LARGEST_GROUP = 30;

  /** `projects` in order, split into as few groups of near-equal size as `largestGroup` allows. */
  static of(
    projects: readonly string[],
    largestGroup = E2eGroups.LARGEST_GROUP,
  ): string[][] {
    const count = Math.ceil(projects.length / largestGroup);
    const startOf = (group: number): number =>
      Math.floor((group * projects.length) / count);

    return Array.from({ length: count }, (_, group) =>
      projects.slice(startOf(group), startOf(group + 1)),
    );
  }
}
