/**
 * The repository a mission is filed under: the tracker repository its flight-rules marker names
 * wins, in the origin's casing when the origin names the same repository; with no tracker it is
 * the `origin` repository of the directory the mission runs in.
 */
export class TrackerRepositoryPreference {
  static preferTracker(props: {
    tracker: string | undefined;
    origin: string | undefined;
  }): string | undefined {
    const { tracker, origin } = props;

    if (tracker === undefined) {
      return origin;
    }
    return origin?.toLowerCase() === tracker.toLowerCase() ? origin : tracker;
  }
}
