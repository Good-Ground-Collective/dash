/** How the files in a session's folder under `permission-asks` are named, and how long each kind may stay. */
export class PendingFileNames {
  static readonly ASK_SUFFIX = '.ask';
  static readonly RAN_SUFFIX = '.ran';
  static readonly ALLOWED_SUFFIX = '.allowed';
  static readonly ABSORBED_SUFFIX = '.absorbed';
  static readonly CREDIT_SUFFIX = '.credit';
  static readonly ASK_MAX_AGE_MS = 20 * 60_000;
  static readonly ALLOWED_MAX_AGE_MS = 60 * 60_000;
  static readonly CREDIT_MAX_AGE_MS = 60_000;
}
