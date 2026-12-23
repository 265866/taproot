import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { IconArrowRight } from '@/components/ui/icons';
import { manageAccountLink } from '@/features/dashboard/model/links';
import { useEmailMask } from '@/hooks/useEmailMask';
import type { ResetChoiceUpdate, ResetSettings } from '@/services/api/resets';
import {
  accountName,
  formatPercent,
  formatWhen,
  holdNote,
  type ResetOutlook,
  type ResetStack,
} from '../model';
import { GrantChoiceControl } from './GrantChoiceControl';
import styles from '../ResetsPage.module.scss';

interface ResetCardProps {
  provider: string;
  stack: ResetStack;
  outlook: ResetOutlook | null;
  settings: ResetSettings;
  /** The plan would spend one of these resets first. */
  nextUp: boolean;
  busy: boolean;
  /** Takes one update per reset in the stack, so none keeps another setting out of sight. */
  onChoice: (updates: ResetChoiceUpdate[]) => void;
  now: number;
}

/**
 * An account's resets of one kind: how many are left, what the next one gives back and when it
 * expires, their choice, and a link to use one by hand.
 */
export function ResetCard({
  provider,
  stack,
  outlook,
  settings,
  nextUp,
  busy,
  onChoice,
  now,
}: ResetCardProps) {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  const { account, grant, grants, left } = stack;
  const owner = mask(accountName(account, t));
  const kindName = t(`resets.kind_name.${grant.kind}`);
  const expires = formatWhen(grant.endsAt, now);
  const note = holdNote(stack, outlook, settings, now);
  const label = grant.label.trim();
  const unusable = account.state === 'signed_out' || account.state === 'disabled';

  return (
    <li
      className={styles.card}
      aria-label={t('resets.card_label', { name: kindName, account: owner })}
    >
      <div className={styles.cardWho}>
        <div className={styles.cardHead}>
          <h3 className={styles.cardTitle}>{kindName}</h3>
          {left !== null && (
            <span className={styles.note}>{t('resets.left', { count: left })}</span>
          )}
          {nextUp && (
            <span className={`${styles.tag} ${styles.tagWarning}`}>{t('resets.next_up')}</span>
          )}
          {outlook && (
            <span
              className={
                outlook.kind === 'not_needed' ? styles.tag : `${styles.tag} ${styles.tagWarning}`
              }
            >
              {t(`resets.forecast.${outlook.kind}`)}
            </span>
          )}
        </div>
        <p className={styles.cardOwner}>{owner}</p>
        {label && (
          <p className={styles.cardLabel} title={mask(label)}>
            {mask(label)}
          </p>
        )}
        {unusable ? (
          <p className={styles.note}>{t(`resets.account.${account.state}`)}</p>
        ) : (
          grant.blockedReason && <p className={styles.note}>{mask(grant.blockedReason)}</p>
        )}
      </div>
      <dl className={styles.facts}>
        <div>
          <dt>{t('resets.gives_back')}</dt>
          <dd>
            {grant.refill === null
              ? '—'
              : t('resets.refill_value', { percent: formatPercent(grant.refill) })}
          </dd>
        </div>
        <div>
          <dt>{t(grants.length > 1 ? 'resets.next_expires' : 'resets.expires')}</dt>
          <dd>
            {expires ? (
              <>
                {expires.relative}
                <span className={styles.subline}>{expires.absolute}</span>
                {outlook?.kind === 'needed' && (
                  <span className={styles.subline}>
                    {t('resets.forecast.needed_line', {
                      time: formatWhen(outlook.at, now)?.absolute,
                    })}
                  </span>
                )}
                {outlook?.kind === 'not_needed' && (
                  <span className={styles.subline}>{t('resets.forecast.not_needed_line')}</span>
                )}
              </>
            ) : (
              t('resets.no_expiry')
            )}
          </dd>
        </div>
      </dl>
      <div className={styles.cardSide}>
        {grant.automatable ? (
          <GrantChoiceControl
            grant={grant}
            name={kindName}
            accountName={owner}
            busy={busy}
            onChoice={(mode, until) =>
              onChoice(
                grants.map((g) => ({ authIndex: account.authIndex, grantId: g.id, mode, until }))
              )
            }
            now={now}
          />
        ) : (
          <p className={styles.note}>{t('resets.manual_only')}</p>
        )}
        {note.length > 0 && (
          <p className={styles.note}>
            {note
              .map((line) =>
                t(`resets.hold_note.${line}`, {
                  percent: formatPercent(settings.minRefill ?? 0.2),
                })
              )
              .join(' ')}
          </p>
        )}
        <div className={styles.cardLinks}>
          {!unusable && (
            <Link className={styles.useNow} to={manageAccountLink(provider, account.authIndex)}>
              {t('resets.use_now')} <IconArrowRight size={14} aria-hidden />
            </Link>
          )}
        </div>
      </div>
    </li>
  );
}
