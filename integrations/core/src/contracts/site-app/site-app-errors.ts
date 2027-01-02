/** Why a call was refused. The word says nothing of what the call held. */
export type SiteAppCallRefusal =
  | 'noToken'
  | 'unverified'
  | 'expired'
  | 'notYetValid'
  | 'issuer'
  | 'audience'
  | 'claims'
  | 'app'
  | 'environment'
  | 'site';

/** A call is not one the provider signed for this app and environment, or names no site to trust. */
export class SiteAppCallRefusedError extends Error {
  override name = 'SiteAppCallRefusedError';
  readonly reason: SiteAppCallRefusal;

  constructor(props: { reason: SiteAppCallRefusal }) {
    super(`The app call was refused: ${props.reason}`);
    this.reason = props.reason;
  }
}

/** The provider's signing keys could not be fetched or read, so a call could not be checked. */
export class SiteAppKeysUnreachableError extends Error {
  override name = 'SiteAppKeysUnreachableError';

  constructor() {
    super('The signing keys could not be reached');
  }
}

/** The site answered that the app's login may not be used. */
export class SiteAppLoginRefusedError extends Error {
  override name = 'SiteAppLoginRefusedError';

  constructor() {
    super('The site refused the app’s login');
  }
}

/** The site could not be reached, or answered with neither an account nor a refused login. */
export class SiteAppSiteUnansweredError extends Error {
  override name = 'SiteAppSiteUnansweredError';

  constructor() {
    super('The site gave no usable answer');
  }
}
