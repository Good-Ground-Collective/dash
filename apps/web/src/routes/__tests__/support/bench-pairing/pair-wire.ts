import { z } from 'zod';

export const projectSettingsSchema = z.object({ missionControlUrl: z.url() });
export const issuedCodeSchema = z
  .object({
    device_code: z.string(),
    user_code: z.string(),
  })
  .transform((wire) => ({
    deviceCode: wire.device_code,
    userCode: wire.user_code,
  }));
export const keyRequestWireSchema = z
  .object({
    grantType: z.string().optional(),
    deviceCode: z.string(),
    clientId: z.string().optional(),
  })
  .transform((request) => ({
    grant_type: request.grantType,
    device_code: request.deviceCode,
    client_id: request.clientId,
  }));
export const codeRequestWireSchema = z
  .object({ clientId: z.string() })
  .transform((request) => ({ client_id: request.clientId }));
export const pairedSchema = z.object({
  apiKey: z.string(),
  benchId: z.string(),
  scopes: z.array(z.string()),
});
export const refusalSchema = z.object({ error: z.string() });
export const recordedSchema = z.object({
  requests: z.array(
    z.object({
      userCode: z.string(),
      status: z.string(),
      benchId: z.string().nullable(),
      harnessUpdate: z.boolean(),
      tasks: z.boolean(),
    }),
  ),
});
