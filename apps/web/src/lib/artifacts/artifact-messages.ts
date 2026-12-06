import { z } from 'zod';
import {
  colorModeSchema,
  themeNameSchema,
  type ThemePreference,
} from '#lib/theme/theme-preference-reader.ts';

const frameMessageBase = {
  source: z.literal('dash-artifact'),
  nonce: z.string(),
};

const optionLabelSchema = z
  .string()
  .min(1)
  .max(200)
  .describe('The label of the option the artifact proposes.');

const commentTextSchema = z
  .string()
  .min(1)
  .max(5000)
  .describe('A general note the artifact proposes.');

const heightSchema = z
  .number()
  .int()
  .min(0)
  .max(20_000)
  .describe('The height of the artifact’s document in CSS pixels.');

/** What an artifact's frame can say to Dash. The artifact is untrusted, so each field is bounded; none of it is acted on until a person sends it from Dash. */
export const artifactEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ready') }),
  z.object({ type: z.literal('select'), optionLabel: optionLabelSchema }),
  z.object({ type: z.literal('comment'), text: commentTextSchema }),
  z.object({ type: z.literal('height'), height: heightSchema }),
]);

export type ArtifactEvent = z.infer<typeof artifactEventSchema>;

const frameMessageSchema = z
  .discriminatedUnion('type', [
    z.object({ ...frameMessageBase, type: z.literal('ready') }),
    z.object({
      ...frameMessageBase,
      type: z.literal('select'),
      optionLabel: optionLabelSchema,
    }),
    z.object({
      ...frameMessageBase,
      type: z.literal('comment'),
      text: commentTextSchema,
    }),
    z.object({
      ...frameMessageBase,
      type: z.literal('height'),
      height: heightSchema,
    }),
  ])
  .transform(({ source: _source, nonce, ...event }) => ({ nonce, event }));

/** What Dash tells the frame so it can switch tokens without reloading. */
export const artifactThemeMessageSchema = z.object({
  type: z.literal('theme'),
  theme: themeNameSchema,
  mode: colorModeSchema,
});

export type ArtifactThemeMessage = z.infer<typeof artifactThemeMessageSchema>;

/** The messages between Dash and an artifact's frame. */
export interface ArtifactMessages {
  /** The event a message carries when it came from `frame` itself with `nonce` and says something Dash knows, or null. */
  read(props: {
    event: MessageEvent;
    frame: MessageEventSource | null;
    nonce: string;
  }): ArtifactEvent | null;
  /** The message that puts the frame in `preference`. */
  theme(preference: ThemePreference): ArtifactThemeMessage;
}

/**
 * Authenticates a message by the window it came from and the frame's own nonce, never by origin: a sandboxed frame's origin is `null`, so every artifact shares it.
 */
export class NonceArtifactMessages implements ArtifactMessages {
  read(props: {
    event: MessageEvent;
    frame: MessageEventSource | null;
    nonce: string;
  }): ArtifactEvent | null {
    if (props.frame === null || props.event.source !== props.frame) {
      return null;
    }
    const message = frameMessageSchema.safeParse(props.event.data);
    if (!message.success || message.data.nonce !== props.nonce) {
      return null;
    }
    return message.data.event;
  }

  theme(preference: ThemePreference): ArtifactThemeMessage {
    return artifactThemeMessageSchema.parse({
      type: 'theme',
      theme: preference.theme,
      mode: preference.mode,
    });
  }
}

export const artifactMessages: ArtifactMessages = new NonceArtifactMessages();
