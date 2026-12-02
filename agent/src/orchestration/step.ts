import {z} from 'zod';

const id = z.string().min(1).max(128);

/** References Go-owned state for one dispatch. Authorization is resolved at execution. */
export const stepDispatch = z.strictObject({
  version: z.literal(1),
  eventId: id,
  runId: id,
  stepId: id,
});

export type StepDispatch = z.infer<typeof stepDispatch>;
