/** The sentence `publish_artifact` refuses a file outside its allowed folders with, written out once for every test that checks a reply. */
export class OutsideFoldersRefusal {
  static message(props: {
    given: string;
    allowed: string;
    notCounted?: string;
    homeUnknown?: boolean;
  }): string {
    const excluded =
      props.notCounted === undefined
        ? ''
        : ` Not counted, because it is the home folder or contains it: ${props.notCounted}.`;
    const unknownHome =
      props.homeUnknown === true
        ? ' The home folder of this machine is not known, so no folder counts.'
        : '';

    return `${props.given}: publish_artifact publishes only files in the working folder, the git checkout it is in, or a temporary folder, and this file is in none of them. Allowed folders for this call: ${props.allowed}.${excluded}${unknownHome}`;
  }
}
