import {
  createElement,
  Fragment,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type RefObject,
} from 'react';
import { useTranslation } from 'react-i18next';
import { apiClient, authFilesApi } from '@/services/api';
import type { AuthFileRefreshResult } from '@/services/api/authFiles';
import {
  holdsSameAccounts,
  isSameAccount,
  isStillListed,
  isSwitched,
  onCredentialsRead,
  replacedNames,
} from '@/features/authFiles/accountIdentity';
import {
  isOkAnswer,
  isSameJson,
  isStatusAnswer,
  orLost,
  UnclearAnswer,
  writeNotice,
} from '@/features/authFiles/answers';
import { getAuthFileRefreshKey } from '@/features/authFiles/manualRefresh';
import { notifyAuthFilesChanged } from '@/features/authFiles/authFilesEvents';
import { providerBreakdown } from '@/features/authFiles/batchSummary';
import { useNotSent } from '@/features/authFiles/hooks/useAccountCheck';
import { useVisit } from '@/features/authFiles/hooks/useVisit';
import { readCredentials } from '@/features/authFiles/readCredentials';
import { mayReplace, sharedNames, storedNames } from '@/features/authFiles/uploadNames';
import { usePageConfirmation } from '@/hooks/usePageConfirmation';
import { useEmailMask } from '@/hooks/useEmailMask';
import { useNotificationStore } from '@/stores';
import type { ConfirmationOptions } from '@/stores/useNotificationStore';
import type { AuthFileItem } from '@/types';
import { formatFileSize } from '@/utils/format';
import { MAX_AUTH_FILE_SIZE } from '@/utils/constants';
import { downloadBlob } from '@/utils/download';
import {
  getTypeLabel,
  isProblemAuthFile,
  isRuntimeOnlyAuthFile,
  normalizeProviderKey,
  supportsAuthFileManualRefresh,
} from '@/features/authFiles/constants';

type DeleteAllOptions = {
  /** A provider key, or 'all'. */
  filter: string;
  problemOnly: boolean;
  disabledOnly: boolean;
  /** Called after a provider-scoped delete, so the caller can leave the emptied scope. */
  onResetFilterToAll?: () => void;
};

export type LoadFilesOptions = {
  /** 后台刷新：不置 loading（网格保持内容），改用 refreshing 标志。 */
  background?: boolean;
};

export type UseAuthFilesDataOptions = {
  /** 文件集发生变更（上传/删除/手动刷新）后触发，供缓存失效等联动。 */
  onFilesMutated?: (names?: string[]) => void;
  /** Files that hold other accounts now, as they were before. What was kept about those is void. */
  onAccountsReplaced?: (before: AuthFileItem[]) => void;
};

export type UseAuthFilesDataResult = {
  files: AuthFileItem[];
  /** Names found to hold another account, until the list has been read again. Nothing acts on them. */
  heldNames: ReadonlySet<string>;
  selectedFiles: Set<string>;
  selectionCount: number;
  loading: boolean;
  refreshing: boolean;
  error: string;
  uploading: boolean;
  deleting: string | null;
  deletingAll: boolean;
  statusUpdating: Record<string, boolean>;
  manualRefreshing: Record<string, boolean>;
  refreshingAllCredentials: boolean;
  refreshResults: AuthFileRefreshResult[] | null;
  closeRefreshResults: () => void;
  handleRefreshAllCredentials: () => void;
  cooldownResetting: Record<string, boolean>;
  batchStatusUpdating: boolean;
  fileInputRef: RefObject<HTMLInputElement | null>;
  loadFiles: (options?: LoadFilesOptions) => Promise<string>;
  handleUploadClick: () => void;
  handleFileChange: (event: ChangeEvent<HTMLInputElement>) => Promise<void>;
  handleDelete: (file: AuthFileItem) => void;
  handleDeleteAll: (options: DeleteAllOptions) => void;
  handleDownload: (name: string) => Promise<void>;
  handleManualRefresh: (item: AuthFileItem) => Promise<void>;
  handleCooldownReset: (item: AuthFileItem) => void;
  handleStatusToggle: (item: AuthFileItem, enabled: boolean) => Promise<void>;
  toggleSelect: (name: string) => void;
  selectAllVisible: (visibleFiles: AuthFileItem[]) => void;
  invertVisibleSelection: (visibleFiles: AuthFileItem[]) => void;
  deselectAll: () => void;
  retainSelection: (names: Iterable<string>) => void;
  batchDownload: (names: string[]) => Promise<void>;
  batchSetStatus: (names: string[], enabled: boolean) => Promise<void>;
  batchDelete: (names: string[]) => void;
};

/** A question in several paragraphs. */
const inParagraphs = (...texts: string[]) =>
  createElement(Fragment, null, ...texts.map((text) => createElement('p', { key: text }, text)));

export function useAuthFilesData(options?: UseAuthFilesDataOptions): UseAuthFilesDataResult {
  const { t } = useTranslation();
  const { showNotification } = useNotificationStore();
  const { mask } = useEmailMask();
  const showConfirmation = usePageConfirmation();
  const { notifyChanged, notifySomeChanged, notifyLeft } = useNotSent();
  const visit = useVisit();
  const onFilesMutated = options?.onFilesMutated;
  const onAccountsReplaced = options?.onAccountsReplaced;

  const [files, setFiles] = useState<AuthFileItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [uploading, setUploading] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [deletingAll, setDeletingAll] = useState(false);
  const [statusUpdating, setStatusUpdating] = useState<Record<string, boolean>>({});
  const [manualRefreshing, setManualRefreshing] = useState<Record<string, boolean>>({});
  const [refreshingAllCredentials, setRefreshingAllCredentials] = useState(false);
  const [refreshResults, setRefreshResults] = useState<AuthFileRefreshResult[] | null>(null);
  const refreshAllPendingRef = useRef(false);
  const closeRefreshResults = useCallback(() => setRefreshResults(null), []);
  const [cooldownResetting, setCooldownResetting] = useState<Record<string, boolean>>({});
  const [batchStatusUpdating, setBatchStatusUpdating] = useState(false);
  const [selectedFiles, setSelectedFiles] = useState<Set<string>>(new Set());
  const [heldNames, setHeldNames] = useState<ReadonlySet<string>>(new Set());
  /** The same, for a press that comes before the lock is drawn. */
  const heldRef = useRef<ReadonlySet<string>>(heldNames);
  const hold = useCallback((names: Iterable<string>) => {
    heldRef.current = new Set(names);
    setHeldNames(heldRef.current);
  }, []);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadPendingRef = useRef(false);
  const manualRefreshPendingRef = useRef<Set<string>>(new Set());
  const cooldownResetPendingRef = useRef<Set<string>>(new Set());
  const batchStatusPendingRef = useRef(false);
  const statusPendingRef = useRef({ revision: -1, keys: new Set<string>() });
  /** 列表请求代号：变更操作会使在途响应过期，防止旧轮询复活已删/已改文件。 */
  const loadRequestIdRef = useRef(0);
  const invalidateInFlightLoads = useCallback(() => {
    loadRequestIdRef.current += 1;
    setLoading(false);
    setRefreshing(false);
  }, []);
  const onFilesMutatedRef = useRef(onFilesMutated);
  useEffect(() => {
    onFilesMutatedRef.current = onFilesMutated;
  }, [onFilesMutated]);
  const selectionCount = selectedFiles.size;
  const toggleSelect = useCallback((name: string) => {
    setSelectedFiles((prev) => {
      const next = new Set(prev);
      if (next.has(name)) {
        next.delete(name);
      } else {
        next.add(name);
      }
      return next;
    });
  }, []);

  const selectAllVisible = useCallback((visibleFiles: AuthFileItem[]) => {
    const nextSelected = visibleFiles
      .filter((file) => !isRuntimeOnlyAuthFile(file))
      .map((file) => file.name);
    if (nextSelected.length === 0) return;
    setSelectedFiles((prev) => {
      const next = new Set(prev);
      nextSelected.forEach((name) => next.add(name));
      return next;
    });
  }, []);

  const invertVisibleSelection = useCallback((visibleFiles: AuthFileItem[]) => {
    const visibleNames = visibleFiles
      .filter((file) => !isRuntimeOnlyAuthFile(file))
      .map((file) => file.name);
    if (visibleNames.length === 0) return;

    setSelectedFiles((prev) => {
      const next = new Set(prev);
      visibleNames.forEach((name) => {
        if (next.has(name)) {
          next.delete(name);
        } else {
          next.add(name);
        }
      });
      return next;
    });
  }, []);

  const deselectAll = useCallback(() => {
    setSelectedFiles(new Set());
  }, []);

  /** Drops selected names outside `names`, such as rows a filter or a collapsed group hides. */
  const retainSelection = useCallback((names: Iterable<string>) => {
    const keep = new Set(names);
    setSelectedFiles((prev) => {
      const next = new Set([...prev].filter((name) => keep.has(name)));
      return next.size === prev.size ? prev : next;
    });
  }, []);

  const applyDeletedFiles = useCallback(
    (names: string[]) => {
      const deletedNames = Array.from(new Set(names.map((name) => name.trim()).filter(Boolean)));
      if (deletedNames.length === 0) return;

      invalidateInFlightLoads();
      onFilesMutatedRef.current?.(deletedNames);
      const deletedSet = new Set(deletedNames);
      setFiles((prev) => prev.filter((file) => !deletedSet.has(file.name)));
      setSelectedFiles((prev) => {
        if (prev.size === 0) return prev;
        let changed = false;
        const next = new Set<string>();
        prev.forEach((name) => {
          if (deletedSet.has(name)) {
            changed = true;
          } else {
            next.add(name);
          }
        });
        return changed ? next : prev;
      });
    },
    [invalidateInFlightLoads]
  );

  /** The question that is open about some accounts. It goes once one of them has changed. */
  const questionRef = useRef<{ asked: AuthFileItem[]; withdraw: () => void } | null>(null);
  const askAbout = useCallback(
    (asked: AuthFileItem[], question: ConfirmationOptions) => {
      const done = () => {
        if (questionRef.current?.asked === asked) questionRef.current = null;
      };
      const withdraw = showConfirmation({
        ...question,
        onConfirm: () => {
          done();
          return question.onConfirm();
        },
        onCancel: done,
      });
      questionRef.current = { asked, withdraw };
    },
    [showConfirmation]
  );
  const onAccountsReplacedRef = useRef(onAccountsReplaced);
  useEffect(() => {
    onAccountsReplacedRef.current = onAccountsReplaced;
  }, [onAccountsReplaced]);
  const shownRef = useRef(files);
  useEffect(() => {
    const before = shownRef.current;
    shownRef.current = files;
    const replaced = new Set(replacedNames(before, files));
    if (replaced.size > 0) {
      onAccountsReplacedRef.current?.(before.filter((file) => replaced.has(file.name)));
    }
    const question = questionRef.current;
    if (!question || holdsSameAccounts(question.asked, files)) return;
    question.withdraw();
    if (question.asked.length === 1) notifyChanged(question.asked[0].name);
    else notifySomeChanged();
  }, [files, notifyChanged, notifySomeChanged]);

  // A name stays selected only while it holds the accounts it held when it was picked.
  const pickedRef = useRef(new Map<string, AuthFileItem[]>());
  useEffect(() => {
    const picked = pickedRef.current;
    for (const name of picked.keys()) if (!selectedFiles.has(name)) picked.delete(name);
    const gone: string[] = [];
    for (const name of selectedFiles) {
      const accounts = picked.get(name) ?? files.filter((file) => file.name === name);
      if (accounts.length > 0 && holdsSameAccounts(accounts, files)) picked.set(name, accounts);
      else gone.push(name);
    }
    if (gone.length === 0) return;
    setSelectedFiles((prev) => new Set([...prev].filter((name) => !gone.includes(name))));
  }, [files, selectedFiles]);

  const loadFiles = useCallback(
    /** Resolves to the error it showed, or '' (also when a newer load took over). */
    async (options?: LoadFilesOptions): Promise<string> => {
      const background = options?.background === true;
      const requestId = ++loadRequestIdRef.current;
      const connectionRevision = apiClient.getConnectionRevision();
      const isCurrentRequest = () =>
        requestId === loadRequestIdRef.current &&
        connectionRevision === apiClient.getConnectionRevision();

      if (background) {
        setRefreshing(true);
      } else {
        setLoading(true);
        setError('');
      }

      try {
        const now = await readCredentials();
        if (!isCurrentRequest()) return ''; // 已被更新的请求/连接/变更取代
        setFiles(now);
        hold([]);
        setError('');
        return '';
      } catch (err: unknown) {
        if (!isCurrentRequest()) return '';
        const errorMessage = err instanceof Error ? err.message : t('notification.refresh_failed');
        setError(errorMessage);
        return errorMessage;
      } finally {
        if (isCurrentRequest()) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [hold, t]
  );

  /** Reads the accounts and shows them. Null when they can't be read. */
  const readBack = useCallback(async (): Promise<AuthFileItem[] | null> => {
    const revision = apiClient.getConnectionRevision();
    try {
      const now = await readCredentials();
      if (revision !== apiClient.getConnectionRevision()) return null;
      invalidateInFlightLoads();
      setFiles(now);
      hold([]);
      return now;
    } catch {
      return null;
    }
  }, [hold, invalidateInFlightLoads]);

  /**
   * Shows accounts that a check found changed. Nothing acts on those until the list has been read
   * once more, so the second press of a double click can't reach an account that just appeared.
   */
  const showChanged = useCallback(
    async (now: AuthFileItem[]) => {
      invalidateInFlightLoads();
      hold([...heldRef.current, ...replacedNames(shownRef.current, now)]);
      setFiles(now);
      await readBack();
    },
    [hold, invalidateInFlightLoads, readBack]
  );
  useEffect(() => onCredentialsRead((now) => void showChanged(now)), [showChanged]);

  /** Reads the accounts right before a write. Null when nothing may be sent or asked any more. */
  const lookAgain = useCallback(async (): Promise<AuthFileItem[] | null> => {
    const isHere = visit();
    const revision = apiClient.getConnectionRevision();
    const now = await readCredentials();
    if (revision !== apiClient.getConnectionRevision()) return null;
    if (isHere()) return now;
    notifyLeft();
    return null;
  }, [notifyLeft, visit]);

  /**
   * Whether a write goes ahead: only while `matches` holds for the accounts as they are now.
   * Otherwise the page shows them, and `now` says which those are.
   */
  const recheck = useCallback(
    async (
      matches: (now: AuthFileItem[]) => boolean
    ): Promise<{ same: true } | { same: false; now: AuthFileItem[] | null }> => {
      const now = await lookAgain();
      if (now && matches(now)) return { same: true };
      if (now) void showChanged(now);
      return { same: false, now };
    },
    [lookAgain, showChanged]
  );

  /**
   * Deletes, and tells how it went by what is still listed. The API client gives an empty answer the
   * look of a success, and a lost one says nothing, so neither is taken for the result.
   */
  const deleteAndLook = useCallback(
    async (names: string[], send: () => Promise<unknown>) => {
      const answer = (await orLost(send())) as {
        failed?: { name: string; error: string }[];
      } | null;
      const refused = answer?.failed ?? [];
      const now = await readBack();
      const deleted = now ? names.filter((name) => !now.some((file) => file.name === name)) : [];
      const unconfirmed = names.filter(
        (name) => !deleted.includes(name) && !refused.some((item) => item.name === name)
      );
      applyDeletedFiles(deleted);
      if (deleted.length > 0) notifyAuthFilesChanged();
      if (unconfirmed.length > 0) {
        showNotification(
          t('auth_files.delete_unconfirmed', {
            names: unconfirmed.join(', '),
          }),
          'warning'
        );
      }
      return { deleted: deleted.length, refused, unconfirmed: unconfirmed.length };
    },
    [applyDeletedFiles, readBack, showNotification, t]
  );

  /** Whose account a credential is, such as "Claude · alice@example.com". */
  const accountText = useCallback(
    (file: AuthFileItem) =>
      [getTypeLabel(t, normalizeProviderKey(String(file.type ?? file.provider ?? ''))), file.email]
        .filter(Boolean)
        .join(' · '),
    [t]
  );

  const handleUploadClick = useCallback(() => {
    if (uploadPendingRef.current) return;
    fileInputRef.current?.click();
  }, []);

  const handleFileChange = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const fileList = event.target.files;
      if (!fileList || fileList.length === 0) return;

      const filesToUpload = Array.from(fileList);
      const validFiles: File[] = [];
      const invalidFiles: string[] = [];
      const oversizedFiles: string[] = [];

      filesToUpload.forEach((file) => {
        if (!file.name.endsWith('.json')) {
          invalidFiles.push(file.name);
          return;
        }
        if (file.size > MAX_AUTH_FILE_SIZE) {
          oversizedFiles.push(file.name);
          return;
        }
        validFiles.push(file);
      });

      if (invalidFiles.length > 0) {
        showNotification(t('auth_files.upload_error_json'), 'error');
      }
      if (oversizedFiles.length > 0) {
        showNotification(
          t('auth_files.upload_error_size', { maxSize: formatFileSize(MAX_AUTH_FILE_SIZE) }),
          'error'
        );
      }

      if (validFiles.length === 0) {
        event.target.value = '';
        return;
      }
      if (uploadPendingRef.current) {
        event.target.value = '';
        return;
      }

      event.target.value = '';

      const takenBy = (upload: string, list: AuthFileItem[]) =>
        list.filter(({ name }) => mayReplace(upload, name));
      const replacedIn = (list: AuthFileItem[]) =>
        list.filter((file) => validFiles.some(({ name }) => mayReplace(name, file.name)));
      const twins = sharedNames(validFiles.map((file) => file.name));

      const send = async (replaced: AuthFileItem[]) => {
        const failed = (await orLost(authFilesApi.uploadFiles(validFiles)))?.failed ?? [];
        const now = await readBack();
        /** Whether a file is there: listed as new, written since, or handed out as it was sent. */
        const arrived = async (file: File) => {
          const there = now ? takenBy(file.name, now) : [];
          const at = (list: AuthFileItem[]) => JSON.stringify(list.map((f) => f.modtime));
          if (twins.length === 0 && there.length > 0) {
            if (at(there) !== at(takenBy(file.name, replaced))) return true;
          }
          const name = there[0]?.name ?? storedNames(file.name)[0];
          return isSameJson(await authFilesApi.downloadText(name), await file.text());
        };
        const refused = new Set(failed.map((item) => item.name));
        const uploaded: string[] = [];
        const unconfirmed: string[] = [];
        for (const file of validFiles.filter(({ name }) => !refused.has(name))) {
          const there = await arrived(file).catch(() => false);
          (there ? uploaded : unconfirmed).push(file.name);
        }
        const successCount = uploaded.length;

        if (unconfirmed.length > 0) {
          showNotification(
            t('auth_files.upload_unconfirmed', {
              names: unconfirmed.join(', '),
            }),
            'warning'
          );
        }
        if (successCount > 0) {
          const suffix = validFiles.length > 1 ? ` (${successCount}/${validFiles.length})` : '';
          showNotification(
            `${t('auth_files.upload_success')}${suffix}`,
            successCount < validFiles.length ? 'warning' : 'success'
          );
          notifyAuthFilesChanged();
          onFilesMutatedRef.current?.(uploaded);
        }

        if (failed.length > 0) {
          const details = failed.map((item) => `${item.name}: ${item.error}`).join('; ');
          showNotification(`${t('notification.upload_failed')}: ${details}`, 'error');
        }
      };

      /** `agreed` is what the person let the files replace. Without it, anything there asks first. */
      const upload = async (agreed: AuthFileItem[] | null): Promise<void> => {
        if (uploadPendingRef.current) return;
        uploadPendingRef.current = true;
        setUploading(true);
        try {
          const now = await lookAgain();
          if (!now) return;
          const there = replacedIn(now);
          if (agreed === null && (there.length > 0 || twins.length > 0)) {
            invalidateInFlightLoads();
            setFiles(now);
            askToReplace(there);
          } else if (agreed === null || holdsSameAccounts(there, agreed)) {
            await send(there);
          } else {
            notifySomeChanged();
            void showChanged(now);
          }
        } catch (err: unknown) {
          const errorMessage = err instanceof Error ? err.message : 'Unknown error';
          showNotification(`${t('notification.upload_failed')}: ${errorMessage}`, 'error');
        } finally {
          uploadPendingRef.current = false;
          setUploading(false);
        }
      };

      const askToReplace = (replaced: AuthFileItem[]) => {
        const parts: string[] = [];
        if (twins.length > 0) {
          parts.push(
            t('auth_files.upload_shared_name', {
              names: twins.join(', '),
            })
          );
        }
        parts.push(
          replaced.length > 0
            ? t('auth_files.upload_replace_confirm', {
                accounts: replaced.map((file) => `${accountText(file)} (${file.name})`).join(', '),
              })
            : t('auth_files.upload_anyway')
        );
        askAbout(replaced, {
          title:
            replaced.length > 0
              ? t('auth_files.upload_replace_title')
              : t('auth_files.upload_shared_title'),
          message: inParagraphs(...parts.map(mask)),
          variant: 'danger',
          confirmText:
            replaced.length > 0 ? t('auth_files.upload_replace_button') : t('common.confirm'),
          onConfirm: () => upload(replaced),
        });
      };

      await upload(null);
    },
    [
      accountText,
      askAbout,
      invalidateInFlightLoads,
      lookAgain,
      mask,
      notifySomeChanged,
      readBack,
      showChanged,
      showNotification,
      t,
    ]
  );

  const handleDelete = useCallback(
    (file: AuthFileItem) => {
      const { name } = file;
      if (heldRef.current.has(name)) return;
      askAbout([file], {
        title: t('auth_files.delete_title'),
        // The name of a file says nothing about whose it is now.
        message: inParagraphs(
          `${t('auth_files.delete_confirm')} "${mask(name)}" ?`,
          mask(accountText(file))
        ),
        variant: 'danger',
        confirmText: t('common.confirm'),
        onConfirm: async () => {
          setDeleting(name);
          try {
            const check = await recheck((now) => holdsSameAccounts([file], now));
            if (!check.same) {
              if (check.now) notifyChanged(name);
              return;
            }
            const { deleted, refused } = await deleteAndLook([name], () =>
              authFilesApi.deleteFile(name)
            );
            if (deleted > 0) showNotification(t('auth_files.delete_success'), 'success');
            for (const item of refused) {
              showNotification(`${t('notification.delete_failed')}: ${item.error}`, 'error');
            }
          } catch (err: unknown) {
            const errorMessage = err instanceof Error ? err.message : '';
            showNotification(`${t('notification.delete_failed')}: ${errorMessage}`, 'error');
          } finally {
            setDeleting(null);
          }
        },
      });
    },
    [accountText, askAbout, mask, notifyChanged, recheck, deleteAndLook, showNotification, t]
  );

  const handleDeleteAll = useCallback(
    (deleteAllOptions: DeleteAllOptions) => {
      const { filter, problemOnly, disabledOnly, onResetFilterToAll } = deleteAllOptions;
      const isFiltered = filter !== 'all';
      const isProblemOnly = problemOnly === true;
      const isDisabledOnly = disabledOnly === true;
      const typeLabel = isFiltered ? getTypeLabel(t, filter) : t('auth_files.filter_all');
      let confirmMessage = t('auth_files.delete_all_confirm');
      if (isDisabledOnly) {
        confirmMessage = isFiltered
          ? t('auth_files.delete_disabled_filtered_confirm', { type: typeLabel })
          : t('auth_files.delete_disabled_confirm');
      } else if (isProblemOnly) {
        confirmMessage = isFiltered
          ? t('auth_files.delete_problem_filtered_confirm', { type: typeLabel })
          : t('auth_files.delete_problem_confirm');
      } else if (isFiltered) {
        confirmMessage = t('auth_files.delete_filtered_confirm', { type: typeLabel });
      }

      const matching = (list: AuthFileItem[]) =>
        list.filter((file) => {
          if (isRuntimeOnlyAuthFile(file)) return false;
          if (
            isFiltered &&
            normalizeProviderKey(String(file.type ?? file.provider ?? '')) !== filter
          ) {
            return false;
          }
          if (isProblemOnly && !isProblemAuthFile(file)) return false;
          if (isDisabledOnly && file.disabled !== true) return false;
          return true;
        });

      const notifyNone = () => {
        let emptyMessage = t('auth_files.delete_filtered_none', { type: typeLabel });
        if (isDisabledOnly) {
          emptyMessage = isFiltered
            ? t('auth_files.delete_disabled_filtered_none', { type: typeLabel })
            : t('auth_files.delete_disabled_none');
        } else if (isProblemOnly) {
          emptyMessage = isFiltered
            ? t('auth_files.delete_problem_filtered_none', { type: typeLabel })
            : t('auth_files.delete_problem_none');
        }
        showNotification(emptyMessage, 'info');
      };

      const filesToDelete = matching(files);
      if (filesToDelete.some((file) => heldRef.current.has(file.name))) return;
      askAbout(filesToDelete, {
        title: t('auth_files.delete_all_title'),
        message: confirmMessage,
        variant: 'danger',
        confirmText: t('common.confirm'),
        onConfirm: async () => {
          setDeletingAll(true);
          try {
            // The list may have grown or shrunk too, and "all" takes whatever is there.
            const check = await recheck((now) => {
              const there = matching(now);
              return (
                there.length === filesToDelete.length && holdsSameAccounts(filesToDelete, there)
              );
            });
            if (!check.same) {
              if (check.now) notifySomeChanged();
              return;
            }
            if (!isFiltered && !isProblemOnly && !isDisabledOnly) {
              const { deleted, refused, unconfirmed } = await deleteAndLook(
                [...new Set(filesToDelete.map((file) => file.name))],
                () => authFilesApi.deleteAll()
              );
              if (refused.length > 0) {
                showNotification(
                  t('auth_files.delete_filtered_partial', {
                    success: deleted,
                    failed: refused.length,
                    type: typeLabel,
                  }),
                  'warning'
                );
              }
              if (refused.length > 0 || unconfirmed > 0) return;
              showNotification(t('auth_files.delete_all_success'), 'success');
              onFilesMutatedRef.current?.();
              deselectAll();
            } else {
              if (filesToDelete.length === 0) {
                notifyNone();
                return;
              }

              const names = [...new Set(filesToDelete.map((file) => file.name))];
              const { deleted: success, refused } = await deleteAndLook(names, () =>
                authFilesApi.deleteFiles(names)
              );
              const failed = refused.length;
              if (success === 0 && failed === 0) return;

              if (failed === 0 && isDisabledOnly) {
                showNotification(
                  isFiltered
                    ? t('auth_files.delete_disabled_filtered_success', {
                        count: success,
                        type: typeLabel,
                      })
                    : t('auth_files.delete_disabled_success', { count: success }),
                  'success'
                );
              } else if (failed === 0 && isProblemOnly) {
                showNotification(
                  isFiltered
                    ? t('auth_files.delete_problem_filtered_success', {
                        count: success,
                        type: typeLabel,
                      })
                    : t('auth_files.delete_problem_success', { count: success }),
                  'success'
                );
              } else if (failed === 0) {
                showNotification(
                  t('auth_files.delete_filtered_success', { count: success, type: typeLabel }),
                  'success'
                );
              } else if (isDisabledOnly) {
                showNotification(
                  t('auth_files.delete_disabled_partial', { success, failed }),
                  'warning'
                );
              } else if (isProblemOnly) {
                showNotification(
                  isFiltered
                    ? t('auth_files.delete_problem_filtered_partial', {
                        success,
                        failed,
                        type: typeLabel,
                      })
                    : t('auth_files.delete_problem_partial', { success, failed }),
                  'warning'
                );
              } else {
                showNotification(
                  t('auth_files.delete_filtered_partial', { success, failed, type: typeLabel }),
                  'warning'
                );
              }

              if (isFiltered) onResetFilterToAll?.();
            }
          } catch (err: unknown) {
            const errorMessage = err instanceof Error ? err.message : '';
            showNotification(`${t('notification.delete_failed')}: ${errorMessage}`, 'error');
          } finally {
            setDeletingAll(false);
          }
        },
      });
    },
    [askAbout, deselectAll, files, notifySomeChanged, recheck, deleteAndLook, showNotification, t]
  );

  const handleDownload = useCallback(
    async (name: string) => {
      const asked = files.filter((file) => file.name === name);
      if (heldRef.current.has(name)) return;
      try {
        const check = await recheck((now) => holdsSameAccounts(asked, now));
        if (!check.same) {
          if (check.now) notifyChanged(name);
          return;
        }
        const blob = await authFilesApi.download(name);
        downloadBlob({ filename: name, blob });
        showNotification(t('auth_files.download_success'), 'success');
      } catch (err: unknown) {
        const errorMessage = err instanceof Error ? err.message : '';
        showNotification(`${t('notification.download_failed')}: ${errorMessage}`, 'error');
      }
    },
    [files, notifyChanged, recheck, showNotification, t]
  );

  const handleManualRefresh = useCallback(
    async (item: AuthFileItem) => {
      const name = item.name.trim();
      const provider = item.type ?? item.provider;
      const key = getAuthFileRefreshKey(item);
      const connectionRevision = apiClient.getConnectionRevision();
      if (
        !name ||
        heldRef.current.has(item.name) ||
        item.disabled === true ||
        isRuntimeOnlyAuthFile(item) ||
        !supportsAuthFileManualRefresh(provider) ||
        refreshAllPendingRef.current ||
        manualRefreshPendingRef.current.has(key)
      ) {
        return;
      }

      manualRefreshPendingRef.current.add(key);
      setManualRefreshing((prev) => ({ ...prev, [key]: true }));

      try {
        const check = await recheck((now) => isStillListed(item, now));
        if (!check.same) {
          if (check.now) notifyChanged(name);
          return;
        }
        const answer = await orLost(
          authFilesApi.requestManualRefresh(name, String(item.authIndex ?? '').trim() || undefined)
        );
        if (connectionRevision !== apiClient.getConnectionRevision()) return;
        if (answer === null) throw new UnclearAnswer(t);
        invalidateInFlightLoads();
        showNotification(t('auth_files.manual_refresh_requested', { name }), 'info');
        notifyAuthFilesChanged();
        onFilesMutatedRef.current?.([name]);
        await loadFiles({ background: true });
      } catch (err: unknown) {
        if (connectionRevision !== apiClient.getConnectionRevision()) return;
        showNotification(
          ...writeNotice(err, (message) => t('auth_files.manual_refresh_failed', { name, message }))
        );
      } finally {
        manualRefreshPendingRef.current.delete(key);
        setManualRefreshing((prev) => {
          if (connectionRevision !== apiClient.getConnectionRevision() || !prev[key]) return prev;
          const next = { ...prev };
          delete next[key];
          return next;
        });
      }
    },
    [invalidateInFlightLoads, loadFiles, notifyChanged, recheck, showNotification, t]
  );

  const handleRefreshAllCredentials = useCallback(() => {
    if (refreshAllPendingRef.current || manualRefreshPendingRef.current.size > 0) return;
    const connectionRevision = apiClient.getConnectionRevision();
    showConfirmation({
      title: t('auth_files.refresh_all_button'),
      message: t('auth_files.refresh_all_confirm'),
      confirmText: t('auth_files.refresh_all_button'),
      onConfirm: async () => {
        if (
          connectionRevision !== apiClient.getConnectionRevision() ||
          refreshAllPendingRef.current ||
          manualRefreshPendingRef.current.size > 0
        )
          return;
        refreshAllPendingRef.current = true;
        setRefreshingAllCredentials(true);
        setRefreshResults(null);
        try {
          const results = await authFilesApi.requestAllManualRefresh();
          if (connectionRevision !== apiClient.getConnectionRevision()) return;
          setRefreshResults(results);
        } catch (err: unknown) {
          if (connectionRevision !== apiClient.getConnectionRevision()) return;
          const message = err instanceof Error ? err.message : t('notification.update_failed');
          showNotification(t('auth_files.refresh_all_failed', { message }), 'error');
        } finally {
          refreshAllPendingRef.current = false;
          if (connectionRevision === apiClient.getConnectionRevision()) {
            setRefreshingAllCredentials(false);
            // Even a timeout can follow partial backend mutations.
            invalidateInFlightLoads();
            onFilesMutatedRef.current?.();
            notifyAuthFilesChanged();
            await loadFiles({ background: true });
          }
        }
      },
    });
  }, [invalidateInFlightLoads, loadFiles, showConfirmation, showNotification, t]);

  const handleCooldownReset = useCallback(
    (item: AuthFileItem) => {
      const authIndex = String(item.authIndex ?? '').trim();
      if (
        !authIndex ||
        !item.cooldownSnapshot?.records?.length ||
        heldRef.current.has(item.name) ||
        cooldownResetPendingRef.current.has(authIndex)
      ) {
        return;
      }

      const connectionRevision = apiClient.getConnectionRevision();
      askAbout([item], {
        title: t('auth_files.cooldown_reset_title'),
        message: t('auth_files.cooldown_reset_confirm', { name: item.name }),
        confirmText: t('auth_files.cooldown_reset_button'),
        variant: 'primary',
        onConfirm: async () => {
          if (
            connectionRevision !== apiClient.getConnectionRevision() ||
            cooldownResetPendingRef.current.has(authIndex)
          ) {
            return;
          }
          cooldownResetPendingRef.current.add(authIndex);
          setCooldownResetting((prev) => ({ ...prev, [authIndex]: true }));

          try {
            const check = await recheck((now) => isStillListed(item, now));
            if (!check.same) {
              if (check.now) notifyChanged(item.name);
              return;
            }
            const answer = await orLost(authFilesApi.resetCooldown(authIndex));
            if (connectionRevision !== apiClient.getConnectionRevision()) return;
            if (!isOkAnswer(answer) || answer?.auth_index !== authIndex) {
              await readBack();
              throw new UnclearAnswer(t);
            }
            invalidateInFlightLoads();
            setFiles((prev) =>
              prev.map((file) =>
                String(file.authIndex ?? '').trim() === authIndex && file.cooldownSnapshot
                  ? {
                      ...file,
                      cooldownSnapshot: {
                        ...file.cooldownSnapshot,
                        receivedAtMs: Date.now(),
                        records: [],
                      },
                    }
                  : file
              )
            );
            showNotification(
              t('auth_files.cooldown_reset_success', { name: item.name }),
              'success'
            );
            await loadFiles({ background: true });
          } catch (err: unknown) {
            if (connectionRevision !== apiClient.getConnectionRevision()) return;
            showNotification(
              ...writeNotice(err, (message) =>
                t('auth_files.cooldown_reset_failed', { name: item.name, message })
              )
            );
          } finally {
            cooldownResetPendingRef.current.delete(authIndex);
            setCooldownResetting((prev) => {
              if (!prev[authIndex]) return prev;
              const next = { ...prev };
              delete next[authIndex];
              return next;
            });
          }
        },
      });
    },
    [
      askAbout,
      invalidateInFlightLoads,
      loadFiles,
      notifyChanged,
      readBack,
      recheck,
      showNotification,
      t,
    ]
  );

  const handleStatusToggle = useCallback(
    async (item: AuthFileItem, enabled: boolean) => {
      if (heldRef.current.has(item.name)) return;
      const revision = apiClient.getConnectionRevision();
      if (statusPendingRef.current.revision !== revision) {
        statusPendingRef.current = { revision, keys: new Set() };
        batchStatusPendingRef.current = false;
        setBatchStatusUpdating(false);
        setStatusUpdating({});
      }
      const key = getAuthFileRefreshKey(item);
      if (statusPendingRef.current.keys.has(key)) return;
      statusPendingRef.current.keys.add(key);
      const name = item.name;
      const nextDisabled = !enabled;
      const previousDisabled = item.disabled === true;

      setStatusUpdating((prev) => ({ ...prev, [key]: true }));
      invalidateInFlightLoads();
      setFiles((prev) =>
        prev.map((f) => (getAuthFileRefreshKey(f) === key ? { ...f, disabled: nextDisabled } : f))
      );

      const show = (disabled: boolean) =>
        setFiles((prev) =>
          revision !== apiClient.getConnectionRevision()
            ? prev
            : prev.map((f) => (isSameAccount(item, f) ? { ...f, disabled } : f))
        );
      const putBack = () => show(previousDisabled);

      try {
        const check = await recheck((now) => isStillListed(item, now));
        if (!check.same) {
          if (check.now) notifyChanged(name);
          else putBack();
          return;
        }
        const res = await orLost(
          authFilesApi.setStatus(
            name,
            nextDisabled,
            String(item.authIndex ?? '').trim() || undefined
          )
        );
        if (revision !== apiClient.getConnectionRevision()) return;
        if (
          !isStatusAnswer(res, nextDisabled) &&
          !isSwitched(item, nextDisabled, await readBack())
        ) {
          throw new UnclearAnswer(t);
        }
        invalidateInFlightLoads();
        // Another row's check may have read the list before this went through.
        show(nextDisabled);
        showNotification(
          enabled
            ? t('auth_files.status_enabled_success', { name })
            : t('auth_files.status_disabled_success', { name }),
          'success'
        );
      } catch (err: unknown) {
        if (revision !== apiClient.getConnectionRevision()) return;
        putBack();
        showNotification(
          ...writeNotice(err, (message) => `${t('notification.update_failed')}: ${message}`)
        );
        // Whether it went through is only in the list.
        await readBack();
      } finally {
        if (revision === apiClient.getConnectionRevision()) {
          statusPendingRef.current.keys.delete(key);
          setStatusUpdating((prev) => {
            if (revision !== apiClient.getConnectionRevision()) return prev;
            const next = { ...prev };
            delete next[key];
            return next;
          });
        }
      }
    },
    [invalidateInFlightLoads, notifyChanged, readBack, recheck, showNotification, t]
  );

  const batchSetStatus = useCallback(
    async (names: string[], enabled: boolean) => {
      const revision = apiClient.getConnectionRevision();
      if (statusPendingRef.current.revision !== revision) {
        statusPendingRef.current = { revision, keys: new Set() };
        batchStatusPendingRef.current = false;
        setBatchStatusUpdating(false);
        setStatusUpdating({});
      }
      if (batchStatusPendingRef.current) return;

      const uniqueNames = new Set(names);
      if (names.some((name) => heldRef.current.has(name))) return;
      const targets = new Map(
        files
          .filter((file) => uniqueNames.has(file.name))
          .map((file) => [getAuthFileRefreshKey(file), file])
      );
      if ([...targets.keys()].some((key) => statusPendingRef.current.keys.has(key))) return;
      const originalDisabled = new Map(
        [...targets].map(([key, file]) => [key, file.disabled === true])
      );
      const targetNames = new Set(originalDisabled.keys());
      const targetNameList = Array.from(targetNames);
      if (targetNameList.length === 0) return;

      const nextDisabled = !enabled;

      batchStatusPendingRef.current = true;
      targetNameList.forEach((key) => statusPendingRef.current.keys.add(key));
      setBatchStatusUpdating(true);
      invalidateInFlightLoads();
      setStatusUpdating((prev) => {
        const next = { ...prev };
        targetNameList.forEach((name) => {
          next[name] = true;
        });
        return next;
      });
      setFiles((prev) =>
        prev.map((file) =>
          targetNames.has(getAuthFileRefreshKey(file)) ? { ...file, disabled: nextDisabled } : file
        )
      );

      const putBack = () =>
        setFiles((prev) =>
          prev.map((file) => {
            const asked = targets.get(getAuthFileRefreshKey(file));
            return asked && isSameAccount(asked, file)
              ? { ...file, disabled: asked.disabled === true }
              : file;
          })
        );

      try {
        const asked = [...targets.values()];
        const check = await recheck((now) => asked.every((file) => isStillListed(file, now)));
        if (!check.same) {
          if (check.now) notifySomeChanged();
          else putBack();
          return;
        }
        const results = await Promise.allSettled(
          targetNameList.map((key) => {
            const file = targets.get(key)!;
            return orLost(
              authFilesApi.setStatus(
                file.name,
                nextDisabled,
                String(file.authIndex ?? '').trim() || undefined
              )
            );
          })
        );
        if (revision !== apiClient.getConnectionRevision()) return;
        const isUnclear = (result: (typeof results)[number]) =>
          result.status === 'fulfilled' && !isStatusAnswer(result.value, nextDisabled);
        const now = results.some(isUnclear) ? await readBack() : null;
        invalidateInFlightLoads();

        let successCount = 0;
        let failCount = 0;
        const unclearNames: string[] = [];
        const failedNames = new Set<string>();
        const confirmedDisabled = new Map<string, boolean>();

        results.forEach((result, index) => {
          const name = targetNameList[index];
          const isDone = isUnclear(result)
            ? isSwitched(targets.get(name)!, nextDisabled, now)
            : result.status === 'fulfilled';
          if (isDone) {
            successCount++;
            confirmedDisabled.set(name, nextDisabled);
          } else {
            if (isUnclear(result)) unclearNames.push(targets.get(name)!.name);
            else failCount++;
            failedNames.add(name);
          }
        });

        setFiles((prev) =>
          revision !== apiClient.getConnectionRevision()
            ? prev
            : prev.map((file) => {
                const key = getAuthFileRefreshKey(file);
                const asked = targets.get(key);
                if (!asked || !isSameAccount(asked, file)) return file;
                if (failedNames.has(key)) {
                  return { ...file, disabled: originalDisabled.get(key) === true };
                }
                if (confirmedDisabled.has(key)) {
                  return { ...file, disabled: confirmedDisabled.get(key) };
                }
                return file;
              })
        );

        if (failCount > 0) {
          showNotification(
            t('auth_files.batch_status_partial', { success: successCount, failed: failCount }),
            'warning'
          );
        } else if (successCount > 0) {
          showNotification(
            t('auth_files.batch_status_success', { count: successCount }),
            'success'
          );
        }
        if (unclearNames.length > 0) {
          showNotification(
            t('auth_files.status_unconfirmed', { names: unclearNames.join(', ') }),
            'warning'
          );
        }
        if (failedNames.size > 0) await readBack();

        deselectAll();
      } catch (err: unknown) {
        // Only the check can throw, so nothing was sent.
        if (revision !== apiClient.getConnectionRevision()) return;
        const errorMessage = err instanceof Error ? err.message : '';
        putBack();
        showNotification(`${t('notification.update_failed')}: ${errorMessage}`, 'error');
      } finally {
        if (revision === apiClient.getConnectionRevision()) {
          batchStatusPendingRef.current = false;
          targetNameList.forEach((key) => statusPendingRef.current.keys.delete(key));
          setBatchStatusUpdating(false);
          setStatusUpdating((prev) => {
            if (revision !== apiClient.getConnectionRevision()) return prev;
            const next = { ...prev };
            targetNameList.forEach((key) => {
              delete next[key];
            });
            return next;
          });
        }
      }
    },
    [
      deselectAll,
      files,
      invalidateInFlightLoads,
      notifySomeChanged,
      readBack,
      recheck,
      showNotification,
      t,
    ]
  );

  const batchDownload = useCallback(
    async (names: string[]) => {
      const uniqueNames = Array.from(new Set(names));
      if (uniqueNames.length === 0) return;

      const wanted = new Set(uniqueNames);
      const asked = files.filter((file) => wanted.has(file.name));
      if (uniqueNames.some((name) => heldRef.current.has(name))) return;
      try {
        const check = await recheck((now) => holdsSameAccounts(asked, now));
        if (!check.same) {
          if (check.now) notifySomeChanged();
          return;
        }
      } catch (err: unknown) {
        const errorMessage = err instanceof Error ? err.message : '';
        showNotification(`${t('notification.download_failed')}: ${errorMessage}`, 'error');
        return;
      }

      let successCount = 0;
      let failCount = 0;

      for (const name of uniqueNames) {
        try {
          const blob = await authFilesApi.download(name);
          downloadBlob({ filename: name, blob });
          successCount++;
        } catch {
          failCount++;
        }
      }

      if (failCount === 0) {
        showNotification(
          t('auth_files.batch_download_success', { count: successCount }),
          'success'
        );
      } else {
        showNotification(
          t('auth_files.batch_download_partial', { success: successCount, failed: failCount }),
          'warning'
        );
      }

      // 与 batchSetStatus 保持一致：批量动作完成后清空选择
      deselectAll();
    },
    [deselectAll, files, notifySomeChanged, recheck, showNotification, t]
  );

  const batchDelete = useCallback(
    (names: string[]) => {
      const wanted = new Set(names);
      const asked = files.filter((file) => wanted.has(file.name));
      if (asked.length === 0 || asked.some((file) => heldRef.current.has(file.name))) return;
      const uniqueNames = Array.from(new Set(asked.map((file) => file.name)));
      askAbout(asked, {
        title: t('auth_files.batch_delete_title'),
        message: t('auth_files.batch_delete_confirm', {
          count: uniqueNames.length,
          providers: providerBreakdown(asked, uniqueNames, (provider) => getTypeLabel(t, provider)),
        }),
        variant: 'danger',
        confirmText: t('common.confirm'),
        onConfirm: async () => {
          try {
            const check = await recheck((now) => holdsSameAccounts(asked, now));
            if (!check.same) {
              if (check.now) notifySomeChanged();
              return;
            }
            const { deleted, refused } = await deleteAndLook(uniqueNames, () =>
              authFilesApi.deleteFiles(uniqueNames)
            );
            if (refused.length > 0) {
              showNotification(
                t('auth_files.delete_filtered_partial', {
                  success: deleted,
                  failed: refused.length,
                  type: t('auth_files.filter_all'),
                }),
                'warning'
              );
            } else if (deleted > 0) {
              showNotification(`${t('auth_files.delete_all_success')} (${deleted})`, 'success');
            }
          } catch (err: unknown) {
            const errorMessage = err instanceof Error ? err.message : '';
            showNotification(`${t('notification.delete_failed')}: ${errorMessage}`, 'error');
          }
        },
      });
    },
    [askAbout, files, notifySomeChanged, recheck, deleteAndLook, showNotification, t]
  );

  return {
    files,
    heldNames,
    selectedFiles,
    selectionCount,
    loading,
    refreshing,
    error,
    uploading,
    deleting,
    deletingAll,
    statusUpdating,
    manualRefreshing,
    refreshingAllCredentials,
    refreshResults,
    closeRefreshResults,
    handleRefreshAllCredentials,
    cooldownResetting,
    batchStatusUpdating,
    fileInputRef,
    loadFiles,
    handleUploadClick,
    handleFileChange,
    handleDelete,
    handleDeleteAll,
    handleDownload,
    handleManualRefresh,
    handleCooldownReset,
    handleStatusToggle,
    toggleSelect,
    selectAllVisible,
    invertVisibleSelection,
    deselectAll,
    retainSelection,
    batchDownload,
    batchSetStatus,
    batchDelete,
  };
}
