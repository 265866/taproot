import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNotificationStore } from '@/stores';
import { oauthApi } from '@/services/api';
import { readPlugins } from '@/features/plugins/readPlugins';
import { getErrorMessage, isRecord } from '@/utils/helpers';
import { isOkAnswer } from '@/features/authFiles/answers';
import { notifyAuthFilesChanged } from '@/features/authFiles/authFilesEvents';
import { createOAuthAttempts, type OAuthAttempt } from '../oauthAttempts';
import { isCallbackFromOtherAttempt, resolveCallbackUrl } from '../callbackUrl';
import {
  buildPluginOAuthProviderCards,
  type OAuthProviderCard,
  type PluginOAuthProviderCard,
} from '../providers';

export interface ProviderFlowState {
  url?: string;
  userCode?: string;
  state?: string;
  status?: 'waiting' | 'success' | 'error';
  error?: string;
  polling?: boolean;
  /** A status request failed for a reason that may pass; polling retries with a backoff. */
  reconnecting?: boolean;
  callbackUrl?: string;
  callbackSubmitting?: boolean;
  callbackStatus?: 'success' | 'error';
  callbackError?: string;
  /** 本地校验失败（未提交到后端），内联展示在输入框下。 */
  callbackValidation?: string;
}

interface UseOAuthFlowsOptions {
  providerCards: OAuthProviderCard[];
  /**
   * 该提供商的对话框是否正开着。开着时结果已在对话框内联展示，不再重复弹 toast；
   * 成功态也会保留到对话框关闭，而不是 5 秒后自动清空。
   */
  isFocused: (provider: string) => boolean;
}

const SUCCESS_RESET_DELAY_MS = 5000;
const POLL_INTERVAL_MS = 3000;
/** The server forgets a pending sign-in after 30 minutes (`oauthSessionTTL`). */
const OAUTH_SESSION_TTL_MS = 30 * 60 * 1000;

const getAuthKey = (provider: string, suffix: string) =>
  `auth_login.${provider.replace('-', '_')}_${suffix}`;

function getErrorStatus(error: unknown): number | undefined {
  if (!isRecord(error)) return undefined;
  return typeof error.status === 'number' ? error.status : undefined;
}

/** A network failure, a timeout, a rate limit, or a server error can pass on its own. */
export const isTransientPollError = (error: unknown): boolean => {
  const status = getErrorStatus(error);
  return status === undefined || status === 408 || status === 429 || status >= 500;
};

/** 已启用且声明 OAuth 能力的插件 → 追加到内置提供商之后。 */
export function usePluginOAuthProviders(apiBase: string) {
  const [pluginProviders, setPluginProviders] = useState<PluginOAuthProviderCard[]>([]);

  useEffect(() => {
    let cancelled = false;
    readPlugins()
      .then((response) => {
        if (!cancelled)
          setPluginProviders(buildPluginOAuthProviderCards(response.plugins, apiBase));
      })
      .catch(() => {
        if (!cancelled) setPluginProviders([]);
      });
    return () => {
      cancelled = true;
    };
  }, [apiBase]);

  return pluginProviders;
}

/**
 * 每个提供商一条独立的登录尝试（attempt）：开始 → 轮询状态 → 成功/失败，
 * 可选的手动回调提交。尝试失效后，已发出的请求落地也不再写状态。
 */
export function useOAuthFlows({ providerCards, isFocused }: UseOAuthFlowsOptions) {
  const { t } = useTranslation();
  const { showNotification } = useNotificationStore();
  const [states, setStates] = useState<Record<string, ProviderFlowState>>({});
  /** 本次会话新增的凭证数。 */
  const [addedCount, setAddedCount] = useState(0);
  const attempts = useRef(
    createOAuthAttempts({
      setTimeout: (callback, delay) => window.setTimeout(callback, delay),
      clearTimeout: (timer) => window.clearTimeout(timer),
    })
  );

  const clearTimers = useCallback(() => {
    attempts.current.invalidateAll();
  }, []);

  useEffect(() => clearTimers, [clearTimers]);

  const providerText = (provider: string, suffix: string) => {
    const card = providerCards.find((item) => item.id === provider);
    return card?.kind === 'plugin'
      ? t(`auth_login.plugin_${suffix}`, { name: card.title })
      : t(getAuthKey(provider, suffix));
  };

  /** 对话框没开时，toast 是唯一的结果反馈。 */
  const notify = (provider: string, message: string, type: 'success' | 'error' | 'warning') => {
    if (!isFocused(provider)) showNotification(message, type);
  };

  const updateProviderState = (provider: string, next: Partial<ProviderFlowState>) => {
    setStates((prev) => ({
      ...prev,
      [provider]: { ...(prev[provider] ?? {}), ...next },
    }));
  };

  const resetProviderAttempt = (provider: string) => {
    attempts.current.get(provider)?.invalidate();
    setStates((prev) => ({ ...prev, [provider]: {} }));
  };

  const completeProviderAuth = (provider: string) => {
    const resetAttempt = attempts.current.begin(provider);
    notifyAuthFilesChanged();
    setAddedCount((count) => count + 1);
    updateProviderState(provider, {
      url: undefined,
      state: undefined,
      status: 'success',
      error: undefined,
      polling: false,
      callbackUrl: '',
      callbackSubmitting: false,
      callbackStatus: undefined,
      callbackError: undefined,
      callbackValidation: undefined,
    });
    // 后台完成时磁贴短暂显示「已添加」；对话框开着则保留成功页，关闭时再清。
    resetAttempt.schedule(() => {
      if (!isFocused(provider)) resetProviderAttempt(provider);
    }, SUCCESS_RESET_DELAY_MS);
  };

  const startPolling = (provider: string, state: string, attempt: OAuthAttempt) => {
    const startedAt = Date.now();
    attempt.poll(
      () => oauthApi.getAuthStatus(state, attempt.signal),
      (res) => {
        updateProviderState(provider, { reconnecting: false });
        if (res.status === 'ok') {
          completeProviderAuth(provider);
          notify(provider, providerText(provider, 'oauth_status_success'), 'success');
        } else if (res.status === 'error') {
          updateProviderState(provider, { status: 'error', error: res.error, polling: false });
          notify(
            provider,
            `${providerText(provider, 'oauth_status_error')} ${res.error || ''}`,
            'error'
          );
        }
        return res.status === 'wait';
      },
      (err) => {
        if (isTransientPollError(err) && Date.now() - startedAt < OAUTH_SESSION_TTL_MS) {
          updateProviderState(provider, { reconnecting: true });
          return true;
        }
        updateProviderState(provider, {
          status: 'error',
          error: getErrorMessage(err),
          polling: false,
          reconnecting: false,
        });
        return false;
      },
      POLL_INTERVAL_MS
    );
  };

  const startAuth = async (provider: string) => {
    const attempt = attempts.current.begin(provider);
    updateProviderState(provider, {
      url: undefined,
      userCode: undefined,
      state: undefined,
      status: 'waiting',
      polling: true,
      reconnecting: false,
      error: undefined,
      callbackStatus: undefined,
      callbackError: undefined,
      callbackValidation: undefined,
      callbackUrl: '',
      callbackSubmitting: false,
    });
    try {
      const res = await oauthApi.startAuth(provider, attempt.signal);
      if (!attempt.isCurrent()) return;
      if (!res.state) {
        const message = t('auth_login.missing_state');
        updateProviderState(provider, {
          url: res.url,
          state: undefined,
          status: 'error',
          error: message,
          polling: false,
        });
        notify(provider, message, 'error');
        return;
      }
      updateProviderState(provider, {
        url: res.url,
        userCode: res.user_code,
        state: res.state,
        status: 'waiting',
        polling: true,
      });
      startPolling(provider, res.state, attempt);
    } catch (err: unknown) {
      if (!attempt.isCurrent()) return;
      const message = getErrorMessage(err);
      updateProviderState(provider, { status: 'error', error: message, polling: false });
      notify(
        provider,
        `${providerText(provider, 'oauth_start_error')}${message ? ` ${message}` : ''}`,
        'error'
      );
    }
  };

  const setCallbackInput = (provider: string, value: string) => {
    updateProviderState(provider, {
      callbackUrl: value,
      callbackStatus: undefined,
      callbackError: undefined,
      callbackValidation: undefined,
    });
  };

  const submitCallback = async (provider: string) => {
    const attempt = attempts.current.get(provider);
    if (!attempt?.isCurrent()) return;
    const rejectInput = (key: string) =>
      updateProviderState(provider, { callbackValidation: t(key) });
    const callbackInput = (states[provider]?.callbackUrl || '').trim();
    if (!callbackInput) {
      rejectInput(
        provider === 'xai'
          ? 'auth_login.xai_callback_required'
          : 'auth_login.oauth_callback_required'
      );
      return;
    }
    const loginState = states[provider]?.state;
    if (isCallbackFromOtherAttempt(callbackInput, loginState)) {
      rejectInput('auth_login.oauth_callback_other_attempt');
      return;
    }
    const redirectUrl = resolveCallbackUrl(provider, callbackInput, loginState);
    if (!redirectUrl) {
      rejectInput(
        provider === 'xai' ? 'auth_login.xai_callback_state_missing' : 'auth_login.missing_state'
      );
      return;
    }
    updateProviderState(provider, {
      callbackSubmitting: true,
      callbackStatus: undefined,
      callbackError: undefined,
      callbackValidation: undefined,
    });
    try {
      const answer = await oauthApi.submitCallback(provider, redirectUrl, attempt.signal);
      if (!attempt.isCurrent()) return;
      if (isOkAnswer(answer)) {
        updateProviderState(provider, { callbackSubmitting: false, callbackStatus: 'success' });
        notify(provider, t('auth_login.oauth_callback_success'), 'success');
      } else {
        const message = t('auth_login.callback_unconfirmed', {
          defaultValue:
            'The server did not confirm this address. Taproot still checks whether the sign-in goes through.',
        });
        updateProviderState(provider, { callbackSubmitting: false, callbackValidation: message });
        notify(provider, message, 'warning');
      }
      // The backend only accepts callbacks for pending logins. If a failed status
      // request stopped polling, resume it so the card can report the outcome.
      if (loginState && !attempt.isPolling()) {
        updateProviderState(provider, { status: 'waiting', error: undefined, polling: true });
        startPolling(provider, loginState, attempt);
      }
    } catch (err: unknown) {
      if (!attempt.isCurrent()) return;
      const status = getErrorStatus(err);
      const message = getErrorMessage(err);
      // The callback endpoint answers 404 only for a sign-in the server no longer has.
      const errorMessage =
        status === 404 ? t('auth_login.oauth_callback_expired') : message || undefined;
      updateProviderState(provider, {
        callbackSubmitting: false,
        callbackStatus: 'error',
        callbackError: errorMessage,
      });
      notify(
        provider,
        errorMessage
          ? `${t('auth_login.oauth_callback_error')} ${errorMessage}`
          : t('auth_login.oauth_callback_error'),
        'error'
      );
    }
  };

  /** 关闭对话框时收起成功页，磁贴回到可再次登录的初始态。 */
  const dismissSuccess = (provider: string) => {
    if (states[provider]?.status === 'success') resetProviderAttempt(provider);
  };

  return {
    states,
    addedCount,
    providerText,
    startAuth,
    submitCallback,
    setCallbackInput,
    dismissSuccess,
  };
}
