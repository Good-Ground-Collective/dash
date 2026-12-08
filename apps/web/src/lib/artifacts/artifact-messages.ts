import { z } from 'zod';
import { artifactTextAnchorSchema } from '#lib/artifacts/passages/artifact-text-anchor.ts';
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

const selectorSchema = z
  .string()
  .min(1)
  .max(1000)
  .describe(
    'A CSS selector that finds the element in the artifact’s document.',
  );

const textSnippetSchema = z
  .string()
  .max(500)
  .describe(
    'The element’s trimmed, whitespace-collapsed text, cut to 500 characters.',
  );

const documentPixelSchema = z.number().min(-1_000_000).max(1_000_000);

const lengthSchema = z.number().min(0).max(1_000_000);

const boxSchema = z
  .object({
    x: documentPixelSchema,
    y: documentPixelSchema,
    width: lengthSchema,
    height: lengthSchema,
  })
  .describe('The element’s box in document CSS pixels.');

const viewportWidthSchema = z
  .number()
  .min(0)
  .max(100_000)
  .describe('The frame’s width in CSS pixels when the element was picked.');

const pinNumberSchema = z
  .number()
  .int()
  .min(0)
  .max(1_000_000)
  .describe('The number shown on a pin.');

const pinNumbersSchema = z.array(pinNumberSchema).max(100);

const selectionBoxSchema = boxSchema.describe(
  'The selected passage’s box in the frame’s viewport, in CSS pixels.',
);

/** Where a comment attaches in an artifact's document; the version it belongs to is added by Dash, never by the frame. */
export const artifactAnchorSchema = z.object({
  selector: selectorSchema,
  textSnippet: textSnippetSchema,
  box: boxSchema,
  viewportWidth: viewportWidthSchema,
});

export type ArtifactAnchor = z.infer<typeof artifactAnchorSchema>;

/** What an artifact's frame can say to Dash. The artifact is untrusted, so each field is bounded; none of it is acted on until a person sends it from Dash. */
export const artifactEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ready') }),
  z.object({ type: z.literal('select'), optionLabel: optionLabelSchema }),
  z.object({ type: z.literal('comment'), text: commentTextSchema }),
  z.object({ type: z.literal('height'), height: heightSchema }),
  z.object({ type: z.literal('picked'), anchor: artifactAnchorSchema }),
  z.object({
    type: z.literal('pins-resolved'),
    attached: pinNumbersSchema,
    detached: pinNumbersSchema,
  }),
  z.object({ type: z.literal('pin'), number: pinNumberSchema }),
  z.object({ type: z.literal('key'), key: z.literal('Escape') }),
  z.object({
    type: z.literal('text-selected'),
    textAnchor: artifactTextAnchorSchema,
    box: selectionBoxSchema,
  }),
  z.object({ type: z.literal('text-selection-cleared') }),
  z.object({
    type: z.literal('text-pins-resolved'),
    attached: pinNumbersSchema,
    detached: pinNumbersSchema,
  }),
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
    z.object({
      ...frameMessageBase,
      type: z.literal('picked'),
      anchor: artifactAnchorSchema,
    }),
    z.object({
      ...frameMessageBase,
      type: z.literal('pins-resolved'),
      attached: pinNumbersSchema,
      detached: pinNumbersSchema,
    }),
    z.object({
      ...frameMessageBase,
      type: z.literal('pin'),
      number: pinNumberSchema,
    }),
    z.object({
      ...frameMessageBase,
      type: z.literal('key'),
      key: z.literal('Escape'),
    }),
    z.object({
      ...frameMessageBase,
      type: z.literal('text-selected'),
      textAnchor: artifactTextAnchorSchema,
      box: selectionBoxSchema,
    }),
    z.object({
      ...frameMessageBase,
      type: z.literal('text-selection-cleared'),
    }),
    z.object({
      ...frameMessageBase,
      type: z.literal('text-pins-resolved'),
      attached: pinNumbersSchema,
      detached: pinNumbersSchema,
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

/** Turns the frame's picker mode on or off. */
export const artifactPickerMessageSchema = z.object({
  type: z.literal('picker'),
  on: z.boolean(),
});

export type ArtifactPickerMessage = z.infer<typeof artifactPickerMessageSchema>;

/** The comments Dash wants pinned in the frame, each with the number to draw. The frame answers with `pins-resolved`. */
export const artifactPinsMessageSchema = z.object({
  type: z.literal('pins'),
  pins: z
    .array(z.object({ number: pinNumberSchema, anchor: artifactAnchorSchema }))
    .max(100),
});

export type ArtifactPinsMessage = z.infer<typeof artifactPinsMessageSchema>;

/** The passages of a document Dash wants marked in the frame, each with the number to draw. The frame answers with `text-pins-resolved`: it marks a passage only where its quote, with its prefix and suffix, is found, and reports the rest as detached. */
export const artifactTextPinsMessageSchema = z.object({
  type: z.literal('text-pins'),
  pins: z
    .array(
      z.object({
        number: pinNumberSchema,
        textAnchor: artifactTextAnchorSchema,
      }),
    )
    .max(100),
});

export type ArtifactTextPinsMessage = z.infer<
  typeof artifactTextPinsMessageSchema
>;

/** Drops the text the person has selected in the frame, once Dash has taken it or let it go. */
export const artifactClearSelectionMessageSchema = z.object({
  type: z.literal('clear-selection'),
});

export type ArtifactClearSelectionMessage = z.infer<
  typeof artifactClearSelectionMessageSchema
>;

/** Scrolls the frame to the pin with this number. */
export const artifactFocusMessageSchema = z.object({
  type: z.literal('focus'),
  number: pinNumberSchema,
});

export type ArtifactFocusMessage = z.infer<typeof artifactFocusMessageSchema>;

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
  /** The message that turns the frame's picker mode on or off. */
  picker(on: boolean): ArtifactPickerMessage;
  /** The message that has the frame pin `pins`, replacing any it drew before. */
  pins(pins: ArtifactPinsMessage['pins']): ArtifactPinsMessage;
  /** The message that has a document's frame mark `pins`, replacing any it marked before. */
  textPins(pins: ArtifactTextPinsMessage['pins']): ArtifactTextPinsMessage;
  /** The message that drops the frame's text selection. */
  clearSelection(): ArtifactClearSelectionMessage;
  /** The message that scrolls the frame to the pin numbered `number`. */
  focus(number: number): ArtifactFocusMessage;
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

  picker(on: boolean): ArtifactPickerMessage {
    return artifactPickerMessageSchema.parse({ type: 'picker', on });
  }

  pins(pins: ArtifactPinsMessage['pins']): ArtifactPinsMessage {
    return artifactPinsMessageSchema.parse({ type: 'pins', pins });
  }

  textPins(pins: ArtifactTextPinsMessage['pins']): ArtifactTextPinsMessage {
    return artifactTextPinsMessageSchema.parse({ type: 'text-pins', pins });
  }

  clearSelection(): ArtifactClearSelectionMessage {
    return artifactClearSelectionMessageSchema.parse({
      type: 'clear-selection',
    });
  }

  focus(number: number): ArtifactFocusMessage {
    return artifactFocusMessageSchema.parse({ type: 'focus', number });
  }
}

export const artifactMessages: ArtifactMessages = new NonceArtifactMessages();
