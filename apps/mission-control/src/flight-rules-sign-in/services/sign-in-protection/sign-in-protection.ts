/** What keeps a sign-in value from being forged while it is away from the service. */
export interface SignInProtection {
  protect(text: string): string;
  /** The text `protect` was given. Throws when the value is not one it made, character for character. */
  reveal(value: string): string;
}
