import { create } from 'zustand';
import type { Backup, RestoreResult } from '@/services/api/taproot';
import type { RestartWatch, RestoreRefusal } from './model/backups';

export interface RestoreRun {
  /** The backup the question names, whatever happens to the list while it is open. */
  backup: Backup;
  busy: boolean;
  refusal: RestoreRefusal | null;
}

/** The last restore that succeeded. */
export interface RestoreDone {
  backup: Backup;
  result: RestoreResult;
  /** Waits for the server when this restore restarts it. */
  watch: RestartWatch | null;
}

interface BackupRuns {
  creating: boolean;
  restore: RestoreRun | null;
  done: RestoreDone | null;
  /** Counts the writes that ended, each of which may have changed the list. */
  ended: number;
}

/**
 * What the page is doing to the server. It lives above the page, so leaving it neither hides how a
 * backup or a restore ended nor lets it be sent twice.
 */
export const useBackupRuns = create<BackupRuns>(() => ({
  creating: false,
  restore: null,
  done: null,
  ended: 0,
}));
