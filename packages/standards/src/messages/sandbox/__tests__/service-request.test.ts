import { MessageContract } from '#src/messages/__tests__/support/message-contract.js';
import { sandboxServiceRequest } from '#src/messages/sandbox/service-request.js';

await MessageContract.describe(sandboxServiceRequest);
