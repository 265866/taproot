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
  confirmation: {
    /** Counts the questions, so each gets a dialog of its own. */
    id: number;
    isOpen: boolean;
    options: ConfirmationOptions | null;
  };
  /**
   * Shows a toast. Successes and information leave after a few seconds, or `duration` milliseconds;
   * warnings and errors stay until they are closed, unless they get a duration. The same words again
   * replace the toast that has them.
   */
  showNotification: (message: string, type?: NotificationType, duration?: number) => void;
  showConfirmation: (options: ConfirmationOptions) => void;
  hideConfirmation: () => void;
}

const TONE: Record<NotificationType, ToastOptions['tone']> = {
  success: 'ok',
  info: 'info',
  warning: 'warning',
  error: 'danger',
};

export const useNotificationStore = create<NotificationState>((set, get) => ({
  confirmation: { id: 0, isOpen: false, options: null },

  showNotification: (message, type = 'info', duration) => {
    toast({ tone: TONE[type], title: message, about: `${type}:${message}`, duration });
  },

  showConfirmation: (options) => {
    // A dialog replaced before it was answered was declined; its caller may be waiting on it.
    const replaced = get().confirmation;
    if (replaced.isOpen && replaced.options !== options) replaced.options?.onCancel?.();
    set({ confirmation: { id: replaced.id + 1, isOpen: true, options } });
  },

  // The options stay, so the dialog keeps its words while it closes.
  hideConfirmation: () =>
    set((state) => ({ confirmation: { ...state.confirmation, isOpen: false } })),
}));
