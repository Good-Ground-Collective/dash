import { STATUS_CODES } from 'node:http';
import type { Socket } from 'node:net';

import type { ConnectionError, FastifyBaseLogger } from 'fastify';

/** By the code of Node's error. Any other code gets `malformedRequest`. */
const answersByCode = new Map([
  [
    'ERR_HTTP_REQUEST_TIMEOUT',
    { status: 408, message: 'Client Timeout', label: 'timeout' },
  ],
  [
    'HPE_HEADER_OVERFLOW',
    {
      status: 431,
      message: 'Exceeded maximum allowed HTTP header size',
      label: 'header_overflow',
    },
  ],
]);

const malformedRequest = {
  status: 400,
  message: 'Client Error',
  label: 'error',
};

export interface ClientErrorResponder {
  /** Answers a request Node couldn't read, and closes its connection. */
  respond(props: {
    error: ConnectionError;
    socket: Socket;
    log: FastifyBaseLogger;
  }): void;
}

/**
 * Gives Fastify's default answers, but logs only the error's code. Node's error carries the
 * bytes it couldn't read as `rawPacket`, which can hold an address with a one-time code, or
 * a credential header.
 */
export class CodeLoggingClientErrorResponder implements ClientErrorResponder {
  respond(props: {
    error: ConnectionError;
    socket: Socket;
    log: FastifyBaseLogger;
  }): void {
    const { error, socket, log } = props;
    if (error.code === 'ECONNRESET' || socket.destroyed) {
      return;
    }

    const { status, message, label } =
      answersByCode.get(error.code) ?? malformedRequest;
    const reason = STATUS_CODES[status];
    const body = JSON.stringify({
      error: reason,
      message,
      statusCode: status,
    });
    log.trace({ code: error.code }, `client ${label}`);

    if (socket.writable) {
      socket.write(
        `HTTP/1.1 ${String(status)} ${String(reason)}\r\nContent-Length: ${String(body.length)}\r\nContent-Type: application/json\r\n\r\n${body}`,
      );
    }
    socket.destroy(error);
  }
}
