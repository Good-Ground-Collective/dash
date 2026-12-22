/** The words the Needs you bubble and its panel use for what is waiting on the person and what only waits to be looked at, which the number leaves out. */
export class NeedsYouBubbleWording {
  static readonly NAME = 'Needs you';

  static readonly NOTHING = 'Nothing needs you right now.';

  static readonly LOOK_AT_HEADING = 'To look at';

  /** What a screen reader reads on the bubble, which never says nothing is there while there are things to look at. */
  static label(props: { count: number; toLookAt: number }): string {
    return `${NeedsYouBubbleWording.NAME}, ${NeedsYouBubbleWording.summary(props)}`;
  }

  /** What a screen reader hears when the bubble changes. */
  static summary(props: { count: number; toLookAt: number }): string {
    const waiting = `${String(props.count)} waiting`;
    if (props.toLookAt === 0) return waiting;

    const lookAt = `${String(props.toLookAt)} to look at`;
    return props.count === 0 ? lookAt : `${waiting}, ${lookAt}`;
  }

  /** What the bubble shows: its name and the number waiting, or, while nothing needs the person and only artifacts wait to be looked at, just how many, which leaves no room for the name in the sidebar. */
  static face(props: {
    count: number;
    toLookAt: number;
  }): { name: string; count: string } | { name: null; lookAt: string } {
    if (props.count === 0 && props.toLookAt > 0) {
      return { name: null, lookAt: NeedsYouBubbleWording.summary(props) };
    }
    return { name: NeedsYouBubbleWording.NAME, count: String(props.count) };
  }
}
