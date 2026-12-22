import { MissionControlError } from '#lib/api/mission-control-error.ts';

/** Explains Mission Control's errors in a sentence for the person. */
export class MissionControlErrorWording {
  private readonly messages: ReadonlyMap<string, string>;

  /** `messages` maps Mission Control error codes to the sentence for this page. */
  constructor(props: { messages: ReadonlyMap<string, string> }) {
    this.messages = props.messages;
  }

  /** A sentence for the person, from Mission Control's error code or message. */
  explain(cause: unknown): string {
    if (!(cause instanceof MissionControlError)) {
      return 'Something went wrong. Try again.';
    }
    return this.messages.get(cause.code) ?? cause.message;
  }
}
