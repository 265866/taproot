import type { TFunction } from 'i18next';
import { getErrorMessage, isRecord } from '@/utils/helpers';

/**
 * What the management API says when it did something. Every write answers `status: "ok"`; an empty
 * body, or one that says otherwise, is no success, whatever its HTTP status.
 */
export const isOkAnswer = (answer: unknown): boolean => isRecord(answer) && answer.status === 'ok';

/** A credential's switch also says where it stands now. */
export const isStatusAnswer = (answer: unknown, disabled: boolean): boolean =>
  isOkAnswer(answer) && (answer as { disabled?: unknown }).disabled === disabled;

/**
 * A server that answered has refused. Without an answer nobody knows, and only a read can say.
 * `http_error` is what taproot's client calls an answer that is not taproot's own, such as a gateway's.
 */
export const isRefusal = (error: unknown): boolean =>
  isRecord(error) && typeof error.status === 'number' && error.code !== 'http_error';

/** The answer to a write, or null when it got lost and only a read can say what was done. */
export const orLost = async <T>(answer: Promise<T>): Promise<T | null> => {
  try {
    return await answer;
  } catch (error: unknown) {
    if (isRefusal(error)) throw error;
    return null;
  }
};

/**
 * A write whose answer got lost, or does not say what it did. It may have changed something, so it
 * counts as neither done nor failed.
 */
export class UnclearAnswer extends Error {
  constructor(t: TFunction, text = 'common.unconfirmed') {
    super(t(text));
    this.name = 'UnclearAnswer';
  }
}

/**
 * The notice about a write that threw: that it failed, in the words of `failed`, or after an unclear
 * answer only that the server did not confirm it. Every page that writes says it with this.
 */
export const writeNotice = (
  error: unknown,
  failed: (message: string) => string
): [text: string, tone: 'warning' | 'error'] =>
  error instanceof UnclearAnswer
    ? [error.message, 'warning']
    : [failed(getErrorMessage(error)), 'error'];

/** A value as JSON, whatever order its fields have. The server sorts them when it writes a file. */
export const sortedJson = (value: unknown): string =>
  JSON.stringify(value, (_, inner: unknown) =>
    isRecord(inner) ? Object.fromEntries(Object.entries(inner).sort()) : inner
  );

/** Whether two texts hold the same JSON; the server writes an upload as it came. */
export const isSameJson = (a: string, b: string): boolean => {
  if (a === b) return true;
  try {
    return JSON.stringify(JSON.parse(a)) === JSON.stringify(JSON.parse(b));
  } catch {
    return false;
  }
};
