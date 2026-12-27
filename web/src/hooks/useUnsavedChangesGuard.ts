import { useCallback, useEffect, useRef } from 'react';
import type { BlockerFunction, Location } from 'react-router';
import { NavigationType, useBlocker, useLocation, useNavigate } from 'react-router';
import { usePageTransitionLayer } from '@/components/common/PageTransitionLayer';
import { usePageConfirmation } from '@/hooks/usePageConfirmation';

type ConfirmationVariant = 'danger' | 'primary' | 'secondary';

export type UnsavedChangesDialog = {
  title: string;
  message: string;
  confirmText: string;
  cancelText: string;
  variant?: ConfirmationVariant;
};

export type UseUnsavedChangesGuardOptions = {
  enabled?: boolean;
  shouldBlock: boolean | BlockerFunction;
  dialog: UnsavedChangesDialog;
};

/** Router-made history entries carry an index; a typed or edited hash makes an entry without one. */
export const isRouterHistoryEntry = (state: unknown): boolean =>
  typeof state === 'object' &&
  state !== null &&
  typeof (state as { idx?: unknown }).idx === 'number';

/** The router location a hash such as `#/usage?tab=pricing` names. */
export function locationFromHash(hash: string): Location {
  const url = new URL(hash.replace(/^#/, '') || '/', 'http://hash.invalid');
  return {
    pathname: url.pathname,
    search: url.search,
    hash: url.hash,
    state: null,
    key: 'default',
  };
}

/** Holds an edited-hash navigation (returns true) or lets the router take it (false). */
type EditedHashGuard = () => boolean;
const editedHashGuards = new Set<EditedHashGuard>();

/**
 * Listens for edited hashes ahead of the router. Window listeners run in the order they were added,
 * whatever their phase, so this must run before the router is created.
 */
export function installEditedHashGuard(target: Pick<Window, 'addEventListener' | 'history'>) {
  target.addEventListener('popstate', (event) => {
    if (isRouterHistoryEntry(target.history.state)) return;
    for (const guard of editedHashGuards) {
      if (guard()) {
        event.stopImmediatePropagation();
        return;
      }
    }
  });
}

// Leaving the app (reload, tab close) is a move to a location no page shares.
const OUTSIDE_APP: Location = { pathname: '', search: '', hash: '', state: null, key: 'default' };

export function useUnsavedChangesGuard(options: UseUnsavedChangesGuardOptions) {
  const { enabled = true, shouldBlock, dialog } = options;
  const askConfirmation = usePageConfirmation();
  const allowNextNavigationUntilRef = useRef(0);
  const allowNextNavigationKeyRef = useRef('');
  const location = useLocation();
  const navigate = useNavigate();

  // Whether the user is still on this page. A page that slides out stays mounted for a moment.
  const isHereRef = useRef(true);
  const isCurrentLayer = usePageTransitionLayer()?.isCurrentLayer ?? true;
  useEffect(() => {
    isHereRef.current = isCurrentLayer;
    return () => {
      isHereRef.current = false;
    };
  }, [isCurrentLayer]);

  const allowNavigationTo = useCallback((nextLocationKey: string) => {
    allowNextNavigationUntilRef.current = Date.now() + 2_000;
    allowNextNavigationKeyRef.current = nextLocationKey;
  }, []);

  const shouldBlockFunction = useCallback<BlockerFunction>(
    (args) => {
      if (!enabled) return false;
      const now = Date.now();

      if (allowNextNavigationUntilRef.current > now) {
        const nextKey = `${args.nextLocation.pathname}${args.nextLocation.search}${args.nextLocation.hash}`;
        if (!allowNextNavigationKeyRef.current) {
          allowNextNavigationKeyRef.current = nextKey;
        }
        if (allowNextNavigationKeyRef.current === nextKey) {
          return false;
        }
      } else if (allowNextNavigationUntilRef.current !== 0) {
        allowNextNavigationUntilRef.current = 0;
        allowNextNavigationKeyRef.current = '';
      }

      return typeof shouldBlock === 'function' ? shouldBlock(args) : shouldBlock;
    },
    [enabled, shouldBlock]
  );

  const blocker = useBlocker(shouldBlockFunction);

  useEffect(() => {
    if (allowNextNavigationUntilRef.current === 0) return;
    allowNextNavigationUntilRef.current = 0;
    allowNextNavigationKeyRef.current = '';
  }, [location.key]);

  const blockerRef = useRef(blocker);
  const dialogRef = useRef(dialog);
  useEffect(() => {
    blockerRef.current = blocker;
    dialogRef.current = dialog;
  }, [blocker, dialog]);

  // Goes where an edited address wanted to go, while the question about that is open.
  const followAddressRef = useRef<(() => void) | null>(null);

  /** Leaves the page once its changes are saved, unless the user has left it already. */
  const leaveAfterSave = useCallback((leave: () => void) => {
    if (!isHereRef.current) return;
    // The user is being asked about leaving for elsewhere, and nothing is unsaved any more. Only one
    // of the two is ever open, because a new question takes the place of the other.
    if (followAddressRef.current) {
      followAddressRef.current();
      return;
    }
    if (blockerRef.current.state === 'blocked') {
      blockerRef.current.proceed();
      return;
    }
    // Allow one navigation: the page still counts as changed until it is gone.
    // A short window is used to avoid stale flags lingering when no navigation happens.
    allowNextNavigationUntilRef.current = Date.now() + 2_000;
    allowNextNavigationKeyRef.current = '';
    leave();
  }, []);

  // One question for as long as the router holds a navigation. A second one, such as the browser's
  // Back, only changes where the held navigation goes, and the answer is about that one.
  const isBlocked = blocker.state === 'blocked';
  useEffect(() => {
    if (!isBlocked) return;
    const { title, message, confirmText, cancelText, variant = 'danger' } = dialogRef.current;
    return askConfirmation({
      title,
      message,
      confirmText,
      cancelText,
      variant,
      onConfirm: () => {
        if (blockerRef.current.state === 'blocked') blockerRef.current.proceed();
      },
      onCancel: () => {
        if (blockerRef.current.state === 'blocked') blockerRef.current.reset();
      },
    });
  }, [askConfirmation, isBlocked]);

  const blocksLeavingApp =
    enabled &&
    (typeof shouldBlock === 'function'
      ? shouldBlock({
          currentLocation: location,
          nextLocation: OUTSIDE_APP,
          historyAction: NavigationType.Pop,
        })
      : shouldBlock);

  useEffect(() => {
    if (!blocksLeavingApp) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [blocksLeavingApp]);

  // useBlocker cannot hold a navigation the router did not make, such as an edited hash: the router
  // just follows it. The guard installed ahead of the router puts the current entry back and asks.
  const routerEntryRef = useRef<{ state: unknown; href: string } | null>(null);
  useEffect(() => {
    routerEntryRef.current = { state: window.history.state, href: window.location.href };
  }, [location.key]);

  useEffect(() => {
    if (!enabled) return;
    const guard: EditedHashGuard = () => {
      const previous = routerEntryRef.current;
      if (!previous) return false;
      const nextLocation = locationFromHash(window.location.hash);
      const blocked = shouldBlockFunction({
        currentLocation: location,
        nextLocation,
        historyAction: NavigationType.Pop,
      });
      if (!blocked) return false;
      window.history.replaceState(previous.state, '', previous.href);
      const target = `${nextLocation.pathname}${nextLocation.search}${nextLocation.hash}`;
      const follow = () => {
        followAddressRef.current = null;
        allowNavigationTo(target);
        navigate(target);
      };
      const withdraw = askConfirmation({
        title: dialog.title,
        message: dialog.message,
        confirmText: dialog.confirmText,
        cancelText: dialog.cancelText,
        variant: dialog.variant ?? 'danger',
        onConfirm: follow,
        onCancel: () => {
          followAddressRef.current = null;
        },
      });
      // After asking, because that declines the question it replaces.
      followAddressRef.current = () => {
        withdraw();
        follow();
      };
      return true;
    };
    editedHashGuards.add(guard);
    return () => {
      editedHashGuards.delete(guard);
    };
  }, [
    allowNavigationTo,
    askConfirmation,
    dialog,
    enabled,
    location,
    navigate,
    shouldBlockFunction,
  ]);

  return { leaveAfterSave, allowNavigationTo };
}
