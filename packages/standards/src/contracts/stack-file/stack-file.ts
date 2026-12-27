import { z } from 'zod';

import { ContractDefinition } from '#src/contracts/contract-definition.js';
import {
  stackCommandArgumentMax,
  stackCommandArgumentsMax,
  stackDockerfileMax,
  stackEnvEntriesMax,
  stackEnvNameMax,
  stackEnvValueMax,
  stackHealthRetriesMax,
  stackHealthSecondsMax,
  stackImageMax,
  stackServiceNameMax,
  stackServicesMax,
} from '#src/contracts/stack-file/stack-file-limits.js';

/** The name of a stack service: a DNS label, so it can be a network alias, and safe as a file name. */
export const stackServiceNameSchema = z
  .string()
  .max(stackServiceNameMax)
  .regex(/^[a-z]([a-z0-9-]{0,61}[a-z0-9])?$/);

const image = z
  .string()
  .max(stackImageMax)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:/@+-]*$/);

const dockerfile = z
  .string()
  .max(stackDockerfileMax)
  .regex(
    /^(?:[^/\\.\p{Cc}][^/\\\p{Cc}]*|\.[^/\\.\p{Cc}][^/\\\p{Cc}]*|\.\.[^/\\\p{Cc}]+)(?:\/(?:[^/\\.\p{Cc}][^/\\\p{Cc}]*|\.[^/\\.\p{Cc}][^/\\\p{Cc}]*|\.\.[^/\\\p{Cc}]+))*$/u,
  );

const command = z
  .array(
    z
      .string()
      .max(stackCommandArgumentMax)
      .regex(/^[^\0]*$/),
  )
  .min(1)
  .max(stackCommandArgumentsMax);

/** The name of an env entry of a stack service. */
export const stackEnvNameSchema = z
  .string()
  .max(stackEnvNameMax)
  .regex(/^[A-Za-z_][A-Za-z0-9_]*$/)
  .meta({ not: { const: '__proto__' } });

const envValue = z
  .string()
  .max(stackEnvValueMax)
  .regex(/^[^\0]*$/);

/** A record schema drops a `__proto__` key without judging it, so the name is refused before the record reads the object. */
const env = z.preprocess(
  (value, context) => {
    if (value instanceof Object && Object.hasOwn(value, '__proto__')) {
      context.addIssue({
        code: 'custom',
        message: '`__proto__` cannot be an env name.',
      });
    }

    return value;
  },
  z
    .record(stackEnvNameSchema, envValue)
    .refine((entries) => Object.keys(entries).length <= stackEnvEntriesMax, {
      error: `At most ${stackEnvEntriesMax} env entries.`,
    })
    .meta({ maxProperties: stackEnvEntriesMax }),
);

const seconds = z.int().min(1).max(stackHealthSecondsMax);

const healthCheck = z.object({
  command: command.describe(
    'Run inside the service container, exec form. Exit status 0 means healthy.',
  ),
  intervalSeconds: seconds.optional().describe('The time between checks.'),
  timeoutSeconds: seconds.optional().describe('The longest one check may run.'),
  retries: z
    .int()
    .min(1)
    .max(stackHealthRetriesMax)
    .optional()
    .describe('How many failed checks in a row make the service unhealthy.'),
  startPeriodSeconds: seconds
    .optional()
    .describe('How long failures are not counted after the service starts.'),
});

const service = z.object({
  name: stackServiceNameSchema.describe(
    'The host name the service has on the task network. Unique across `default` and `optional`; a reader checks this.',
  ),
  image: image.describe('The image reference the service runs.'),
  command: command
    .optional()
    .describe('Replaces the command of the image, exec form.'),
  env: env
    .optional()
    .describe('The environment of the service. A reader never logs a value.'),
  port: z.int().min(1).max(65_535).describe('The port the service listens on.'),
  healthCheck: healthCheck
    .optional()
    .describe('How to tell the service is ready.'),
});

const services = z.object({
  default: z
    .array(service)
    .max(stackServicesMax)
    .optional()
    .describe('Started before the agent.'),
  optional: z
    .array(service)
    .max(stackServicesMax)
    .optional()
    .describe('Started only when the agent asks for one by name.'),
});

/** The repository stack file, `.dash/stack.yaml`: the image a boxed task runs in and the services beside it. It is untrusted input to a daemon on a person's machine. Readers ignore fields they don't know, and refuse a `null` for any field they do. */
export const stackFile = new ContractDefinition({
  name: 'stack-file',
  version: '1.0',
  schema: z
    .object({
      image: image
        .optional()
        .describe(
          'The image the task runs in. A file holds exactly one of `image` and `dockerfile`.',
        ),
      dockerfile: dockerfile
        .optional()
        .describe(
          'The Dockerfile the sandbox image is built from, relative to the repository root. This check is on the text only: the consumer must also refuse a symlink that leaves the repository when it opens the file, and the same for `.dash/stack.yaml` itself.',
        ),
      services: services
        .optional()
        .describe('The services the repository declares.'),
    })
    .superRefine((file, context) => {
      if ((file.image === undefined) === (file.dockerfile === undefined)) {
        context.addIssue({
          code: 'custom',
          message: 'Give exactly one of `image` and `dockerfile`.',
        });
      }

      const names = new Set<string>();
      for (const list of ['default', 'optional'] as const) {
        for (const [index, { name }] of (
          file.services?.[list] ?? []
        ).entries()) {
          if (names.has(name)) {
            context.addIssue({
              code: 'custom',
              path: ['services', list, index, 'name'],
              message: 'Another service already has this name.',
            });
          }
          names.add(name);
        }
      }
    })
    .meta({
      anyOf: [
        { properties: { image: {} }, required: ['image'] },
        { properties: { dockerfile: {} }, required: ['dockerfile'] },
      ],
      not: {
        properties: { image: {}, dockerfile: {} },
        required: ['image', 'dockerfile'],
      },
    }),
});

export type StackFile = z.infer<typeof stackFile.schema>;
export type StackService = z.infer<typeof service>;
export type StackHealthCheck = z.infer<typeof healthCheck>;
