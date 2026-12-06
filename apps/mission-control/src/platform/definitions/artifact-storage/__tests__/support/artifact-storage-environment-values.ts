/** The six artifact storage variables a production environment sets, with a throwaway key pair that opens nothing. */
export class ArtifactStorageEnvironmentValues {
  static environment() {
    return {
      ARTIFACT_S3_ENDPOINT: 'https://us-southeast-1.linodeobjects.com',
      ARTIFACT_S3_REGION: 'us-southeast-1',
      ARTIFACT_S3_BUCKET: 'dash-artifacts',
      ARTIFACT_S3_ACCESS_KEY_ID: 'test-access-key-id',
      ARTIFACT_S3_SECRET_ACCESS_KEY: 'test-secret-access-key',
      ARTIFACT_ORIGIN: 'https://artifacts.doublel.studio',
    };
  }
}
