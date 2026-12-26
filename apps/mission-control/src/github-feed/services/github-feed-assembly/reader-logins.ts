import { LinkedLogins } from '#src/connections/services/linked-logins/linked-logins.ts';
import type { ConnectionRecords } from '#src/github-feed/repositories/github-records/github-record-reader.ts';

/** The GitHub logins whose work on one connection is the reader's. */
export class ReaderLogins {
  /** Answers whether a login is the reader's on the connection. The linked login counts on every connection, and on a guest connection the reader added so does the login its token was read with. */
  static matcherFor(props: {
    connection: ConnectionRecords;
    readerUserId: string;
    readerLogin: string | null;
  }): (login: string | null) => boolean {
    const { connection, readerUserId, readerLogin } = props;
    const tokenLogin =
      connection.kind === 'guest' && connection.connectedBy === readerUserId
        ? connection.viewerLogin
        : null;
    const logins = [readerLogin, tokenLogin].filter((own) => own !== null);
    return (login) => logins.some((own) => LinkedLogins.same(login, own));
  }
}
