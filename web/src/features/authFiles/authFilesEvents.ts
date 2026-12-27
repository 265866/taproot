export const AUTH_FILES_CHANGED_EVENT = 'auth-files-changed';

/** An editor wrote a provider's excluded models or aliases, or may have. */
export const OAUTH_RULES_CHANGED_EVENT = 'oauth-rules-changed';

export const notifyOAuthRulesChanged = () => {
  window.dispatchEvent(new Event(OAUTH_RULES_CHANGED_EVENT));
};

export const notifyAuthFilesChanged = () => {
  window.dispatchEvent(new Event(AUTH_FILES_CHANGED_EVENT));
};
