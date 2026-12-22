/** The Apple push service a device token belongs to: `sandbox` for development builds, `production` for App Store and TestFlight builds. */
export const apnsEnvironments = ['sandbox', 'production'] as const;

export type ApnsEnvironment = (typeof apnsEnvironments)[number];
