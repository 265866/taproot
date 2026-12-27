import { isRecord } from '@/utils/helpers';

/**
 * What the management API says when it did something. Every write answers `status: "ok"`; an empty
 * body, or one that says otherwise, is no success, whatever its HTTP status.
 */
export const isOkAnswer = (answer: unknown): boolean => isRecord(answer) && answer.status === 'ok';

/** A credential's switch also says where it stands now. */
export const isStatusAnswer = (answer: unknown, disabled: boolean): boolean =>
  isOkAnswer(answer) && (answer as { disabled?: unknown }).disabled === disabled;

/** A server that answered has refused. Without an answer nobody knows, and only a read can say. */
export const isRefusal = (error: unknown): boolean =>
  isRecord(error) && typeof error.status === 'number';

/** Whether two texts hold the same JSON; the server writes an upload as it came. */
export const isSameJson = (a: string, b: string): boolean => {
  if (a === b) return true;
  try {
    return JSON.stringify(JSON.parse(a)) === JSON.stringify(JSON.parse(b));
  } catch {
    return false;
  }
};
