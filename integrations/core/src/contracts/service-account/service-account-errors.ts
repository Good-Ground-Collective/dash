/** The provider refused a service account's client id and secret. */
export class ClientCredentialsRefusedError extends Error {
  override name = 'ClientCredentialsRefusedError';

  constructor(props: { provider: string }) {
    super(`${props.provider} refused the client id and secret`);
  }
}
