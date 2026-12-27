import { MessageContract } from '#src/messages/__tests__/support/message-contract.js';
import { sandboxServiceReply } from '#src/messages/sandbox/service-reply.js';

await MessageContract.describe(sandboxServiceReply);
