/**
 * The refusal sentence of a file outside the folders `publish_artifact` may publish from, as
 * the tests expect it. The product builds the same sentence in `OutsideArtifactFoldersError`;
 * this copy is the one place the tests write it out, so a change to either shows as a failure.
 */
export class OutsideFoldersRefusal {
  static message(props: {
    given: string;
    allowed: string;
    notCounted?: string;
    homeKnown?: boolean;
  }): string {
    const excluded =
      props.notCounted === undefined
        ? ''
        : ` Not counted, because it is the home folder or contains it: ${props.notCounted}.`;
    const homeNotKnown =
      props.homeKnown === false
        ? ' The home folder of this machine is not known, so no folder counts.'
        : '';

    return `${props.given}: publish_artifact publishes only files in the working folder, the git checkout it is in, or a temporary folder, and this file is in none of them. Allowed folders for this call: ${props.allowed}.${excluded}${homeNotKnown}`;
  }
}
