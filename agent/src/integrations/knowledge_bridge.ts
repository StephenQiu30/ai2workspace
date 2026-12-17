import {z} from 'zod';

const bridgeReplyEnvelope = z.strictObject({
  payload: z.unknown(),
});

export class KnowledgeBridgeError extends Error {
  constructor(
    readonly kind: string,
    readonly statusCode?: number,
    message?: string,
  ) {
    super(
      message ??
        `Go knowledge bridge failed for ${kind}` +
          (statusCode ? ` (HTTP ${statusCode})` : ''),
    );
    this.name = 'KnowledgeBridgeError';
  }
}

export interface KnowledgeBridgeClient {
  call(
    kind: 'search' | 'read' | 'model',
    payload: unknown,
    signal: AbortSignal,
  ): Promise<unknown>;
}

/** HTTP bridge client used by the independent agent service to call Go-owned tools and model accounting. */
export function createKnowledgeBridgeClient(
  callbackUrl: URL,
  callbackToken: string,
): KnowledgeBridgeClient {
  return {
    async call(kind, payload, signal) {
      const response = await fetch(callbackUrl, {
        method: 'POST',
        redirect: 'error',
        headers: {
          authorization: 'Bearer ' + callbackToken,
          'content-type': 'application/json',
        },
        body: JSON.stringify({kind, payload}),
        signal,
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new KnowledgeBridgeError(kind, response.status);
      }
      const parsed = bridgeReplyEnvelope.safeParse(await response.json());
      if (!parsed.success) {
        throw new KnowledgeBridgeError(
          kind,
          response.status,
          'invalid bridge response',
        );
      }
      return parsed.data.payload;
    },
  };
}
