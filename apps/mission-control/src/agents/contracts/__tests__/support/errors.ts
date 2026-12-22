/** The folder the iOS app's golden files are written to is not there, so writing would leave the committed files unchecked. */
export class IosFixtureDirectoryMissingError extends Error {
  override name = 'IosFixtureDirectoryMissingError';

  constructor(props: { directory: string; cause: unknown }) {
    super(
      `The iOS fixture folder is missing. Expected it at ${props.directory}`,
      {
        cause: props.cause,
      },
    );
  }
}
