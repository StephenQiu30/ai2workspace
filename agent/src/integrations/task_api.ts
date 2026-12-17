import {z} from 'zod';
import type {StepDispatch} from '../orchestration/step.js';

const claimResponse = z.discriminatedUnion('status', [
  z.object({status: z.literal('settled')}),
  z.object({
    status: z.literal('execute'),
    token: z.uuid(),
    prompt: z.string().min(1),
    leaseMs: z.number().int().positive(),
  }),
]);

export type StepReceipt =
  | {status: 'succeeded'; result: string}
  | {status: 'failed'; failure: 'timeout' | 'model_failed'};

export class TaskApiError extends Error {
  constructor(
    readonly statusCode: number,
    readonly path: string,
  ) {
    super(`Go task API returned HTTP ${statusCode} for ${path}`);
    this.name = 'TaskApiError';
  }
}

export class TaskApi {
  constructor(
    private readonly origin: URL,
    private readonly token: string,
  ) {}

  async claim(step: StepDispatch, signal: AbortSignal) {
    const response = await this.post(
      '/internal/agent/steps/claim',
      step,
      signal,
    );
    return claimResponse.parse(await response.json());
  }

  async complete(
    step: StepDispatch,
    token: string,
    receipt: StepReceipt,
    signal: AbortSignal,
  ): Promise<void> {
    const path =
      '/internal/agent/tasks/' +
      encodeURIComponent(step.runId) +
      '/steps/' +
      encodeURIComponent(step.stepId) +
      '/receipt';
    await this.post(path, {...receipt, token}, signal);
  }

  private async post(path: string, body: object, signal: AbortSignal) {
    const response = await fetch(new URL(path, this.origin), {
      method: 'POST',
      redirect: 'error',
      headers: {
        authorization: 'Bearer ' + this.token,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new TaskApiError(response.status, path);
    }
    return response;
  }
}
