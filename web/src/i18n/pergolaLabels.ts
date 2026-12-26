import type { TFunction } from 'i18next';
import type { PergolaLabels } from 'pergola';

type Severity = keyof PergolaLabels['severity'];
type KeyName = keyof PergolaLabels['keyNames'];

const SEVERITIES: Record<Severity, string> = {
  blocking: 'blocking',
  'at-risk': 'at_risk',
  overdue: 'overdue',
  waiting: 'waiting',
  critical: 'critical',
  warning: 'warning',
  info: 'info',
  recovered: 'recovered',
  ok: 'ok',
};

/** Arrows and platform symbols read the same in every language. */
const KEY_SYMBOLS = {
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
} satisfies Partial<Record<KeyName, string>>;

export interface LabelFacts {
  /** The sidebar's shortcut on this platform, such as "Ctrl+B". */
  sidebarShortcut: string;
  /** Everything that needs the user, which the phone menu button says. */
  attention: number;
}

/**
 * Every word of Pergola's own, from the catalogs: `pergola.json`, and the shell's and the console's
 * where they already have one. The return type names them all, so a release that adds one does not
 * compile until it has a text here.
 */
export function pergolaLabels(
  t: TFunction,
  { sidebarShortcut, attention }: LabelFacts
): PergolaLabels {
  const own = (key: string, values?: Record<string, unknown>) =>
    t(`pergola.${key}`, values ?? {}) as string;
  return {
    // The frame
    skipToContent: t('shell.skip_to_content'),
    mainNavigation: t('shell.main_navigation'),
    openMenu: t('sidebar.open_navigation'),
    closeMenu: t('sidebar.close_navigation'),
    // Pergola counts the red badges only. The words give the whole number.
    needAttention: () => t('sidebar.attention', { count: attention }),
    collapseSidebar: `${t('sidebar.collapse')} (${sidebarShortcut})`,
    expandSidebar: `${t('sidebar.expand')} (${sidebarShortcut})`,
    back: t('common.back'),
    refresh: t('header.refresh_all'),
    refreshing: own('refreshing'),
    refreshFailed: t('notification.refresh_failed'),
    breadcrumbs: own('breadcrumbs'),
    copyPath: own('copy_path'),
    unsaved: own('unsaved'),
    theme: t('theme.switch'),
    themeDark: t('theme.dark'),
    themeLight: t('theme.light'),
    themeAuto: t('theme.auto'),
    settings: t('nav.settings'),
    signIn: own('sign_in'),
    signingIn: own('signing_in'),
    signInFailed: own('sign_in_failed'),

    // Sections and content
    loading: t('console.loading'),
    loadFailed: t('console.section_error_bare'),
    loadFailedBecause: (message) => t('console.section_error', { message }),
    refreshFailedBecause: (message) => own('refresh_failed_because', { message }),
    retry: t('console.retry'),
    stale: t('console.stale'),
    statusUnknown: own('status_unknown'),
    needsYou: own('needs_you'),
    nothingNeeded: own('nothing_needed'),
    more: (count) => own('more', { count }),
    fewer: own('fewer'),
    showAll: own('show_all'),
    showLess: own('show_less'),
    details: (title) => own('details', { title }),
    actionOn: (action, title) => own('action_on', { action, title }),
    actionFailed: own('action_failed'),
    unknown: own('unknown'),
    crashed: own('crashed'),
    severity: Object.fromEntries(
      Object.entries(SEVERITIES).map(([severity, key]) => [severity, t(`console.severity.${key}`)])
    ) as Record<Severity, string>,

    // Tables
    sortBy: own('sort_by'),
    sortAscending: own('sort_ascending'),
    sortDescending: own('sort_descending'),
    noRows: own('no_rows'),
    noRowsMatch: own('no_rows_match'),
    undo: own('undo'),
    clearSearch: own('clear_search'),
    clearFilters: own('clear_filters'),
    newer: own('newer'),
    older: own('older'),
    loadMore: own('load_more'),
    scrollForMore: own('scroll_for_more'),

    // Controls
    newTab: own('new_tab'),
    moreActions: own('more_actions'),
    close: t('common.close'),
    cancel: t('common.cancel'),
    done: t('common.done'),
    save: t('common.save'),
    unsavedChanges: t('common.unsaved_changes_title'),
    saving: own('saving'),
    saved: own('saved'),
    discard: own('discard'),
    useDefault: own('use_default'),
    optional: own('optional'),
    show: own('show'),
    hide: own('hide'),
    copy: t('common.copy'),
    copied: own('copied'),
    copyBlocked: own('copy_blocked'),
    notInList: own('not_in_list'),
    blockedOption: (label, reason) => own('blocked_option', { label, reason }),
    noMatch: own('no_match'),
    create: (text) => own('create', { text }),
    numberUnreadable: own('number_unreadable'),
    numberTooLarge: own('number_too_large'),
    numberWhole: own('number_whole'),
    numberRange: (min, max) => {
      if (max === undefined) return own('number_min', { min });
      return min === undefined ? own('number_max', { max }) : own('number_range', { min, max });
    },
    typeToConfirm: (text) => own('type_to_confirm', { text }),
    notifications: t('notification.region_label'),
    dismiss: t('common.close'),
    shortcuts: own('shortcuts'),
    keyOr: own('key_or'),
    keyThen: own('key_then'),
    keyNames: {
      Mod: own('key.ctrl'),
      Ctrl: own('key.ctrl'),
      Control: own('key.ctrl'),
      Shift: own('key.shift'),
      Alt: own('key.alt'),
      Meta: own('key.meta'),
      Enter: own('key.enter'),
      Escape: own('key.escape'),
      Space: own('key.space'),
      Tab: own('key.tab'),
      ...KEY_SYMBOLS,
    },
    keyNamesMac: { Mod: '⌘', Meta: '⌘', Alt: '⌥', Shift: '⇧', Ctrl: '⌃', Control: '⌃' },

    // Times, copying, and leaving
    never: own('never'),
    updated: own('updated'),
    notLoaded: t('console.not_loaded'),
    updateFailed: own('update_failed'),
    expired: own('expired'),
    noAnswer: (seconds) => own('no_answer', { seconds }),
    leaveTitle: own('leave_title'),
    leaveBody: (what) =>
      what.length === 0 ? own('leave_body') : own('leave_body_what', { what: what.join(', ') }),
    leaveConfirm: t('common.leave'),
    leaveCancel: t('common.stay'),
  };
}
