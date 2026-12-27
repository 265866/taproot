/**
 * Toasts and confirmations, from anywhere, outside React too. Pergola draws both: `AppNotices` holds
 * its hosts and asks the open confirmation.
 */

import { create } from 'zustand';
import type { ReactNode } from 'react';
import { toast, type ToastOptions } from 'pergola';
import type { NotificationType } from '@/types';

export interface ConfirmationOptions {
  title?: string;
  message: ReactNode;
  confirmText?: string;
  cancelText?: string;
  variant?: 'danger' | 'primary' | 'secondary';
  onConfirm: () => void | Promise<void>;
  onCancel?: () => void;
}

interface NotificationState {
  /** The newest notice, for a dialog that is open: see `components/common/Dialog.tsx`. */
  latest: {
    id: number;
    /** The toast's id. */
    toast: string;
    message: string;
    type: NotificationType;
    duration?: number;
  } | null;
  confirmation: {
    /** Counts the questions, so each gets a dialog of its own. */
    id: number;
    isOpen: boolean;
    /** It was confirmed, and what it asked about is being done. */
    answered: boolean;
    options: ConfirmationOptions | null;
  };
  /**
   * Shows a toast. Successes and information leave after a few seconds, or `duration` milliseconds;
   * warnings and errors stay until they are closed, unless they get a duration. The same words again
   * replace the toast that has them.
   */
  showNotification: (message: string, type?: NotificationType, duration?: number) => void;
  /**
   * Asks. The returned function withdraws the question, and counts as Cancel while it is unanswered.
   * A page's own questions go through `usePageConfirmation`, which does that when the page is left.
   */
  showConfirmation: (options: ConfirmationOptions) => () => void;
  /** Does what the open question asked about. */
  answerConfirmation: () => Promise<void>;
  hideConfirmation: () => void;
}

const TONE: Record<NotificationType, ToastOptions['tone']> = {
  success: 'ok',
  info: 'info',
  warning: 'warning',
  error: 'danger',
};

export const useNotificationStore = create<NotificationState>((set, get) => ({
  latest: null,
  confirmation: { id: 0, isOpen: false, answered: false, options: null },

  showNotification: (message, type = 'info', duration) => {
    const id = toast({ tone: TONE[type], title: message, about: `${type}:${message}`, duration });
    set(({ latest }) => ({
      latest: { id: (latest?.id ?? 0) + 1, toast: id, message, type, duration },
    }));
  },

  showConfirmation: (options) => {
    const { confirmation } = get();
    const id = confirmation.id + 1;
    // A dialog replaced before it was answered was declined; its caller may be waiting on it.
    const declined = confirmation.isOpen && !confirmation.answered ? confirmation.options : null;
    set({ confirmation: { id, isOpen: true, answered: false, options } });
    declined?.onCancel?.();
    return () => {
      const now = get().confirmation;
      if (now.id !== id || !now.isOpen) return;
      get().hideConfirmation();
      if (!now.answered) options.onCancel?.();
    };
  },

  answerConfirmation: async () => {
    const { id, options } = get().confirmation;
    const mark = (answered: boolean) =>
      set(({ confirmation }) => ({
        confirmation: confirmation.id === id ? { ...confirmation, answered } : confirmation,
      }));
    mark(true);
    try {
      await options?.onConfirm();
    } catch (error: unknown) {
      // The dialog shows why and stays, to be tried again or declined.
      mark(false);
      throw error;
    }
  },

  // The options stay, so the dialog keeps its words while it closes.
  hideConfirmation: () =>
    set((state) => ({ confirmation: { ...state.confirmation, isOpen: false } })),
}));
