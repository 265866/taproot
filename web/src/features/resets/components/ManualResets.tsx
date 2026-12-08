import { useTranslation } from 'react-i18next';
import claude from '@/features/taproot-quota/components/claude/ClaudeLimits.module.scss';
import { useClaudeQuotaPanel } from '@/features/taproot-quota/components/claude/useClaudeQuotaPanel';
import { ledgerResetGrantSource } from '@/features/taproot-quota/live/providers/claude/resetGrantCache';
import type { AuthFileItem } from '@/types';

interface ManualResetsProps {
  file: AuthFileItem;
  /** Already masked when emails are hidden. */
  name: string;
  refreshToken: unknown;
  /** After a redeem, so the page reads `/resets` again. */
  onRedeemed: () => void;
  now: number;
}

/** The account's limits and its reset rows with their Redeem buttons, as Accounts' Manage shows. */
export function ManualResets({ file, name, refreshToken, onRedeemed, now }: ManualResetsProps) {
  const { t } = useTranslation();
  const panel = useClaudeQuotaPanel({
    file,
    name,
    surface: 'sheet',
    usage: null,
    usageReadAt: null,
    preferGrantRead: true,
    enabled: true,
    disabled: Boolean(file.disabled),
    refreshToken,
    onRefresh: onRedeemed,
    source: ledgerResetGrantSource,
    now,
  });
  return (
    <div>
      {panel.notice}
      {panel.limits}
      {panel.message && (
        <p role="status" className={claude.message}>
          {t(`claude_reset.${panel.message}`)}
        </p>
      )}
      {panel.resets}
    </div>
  );
}
