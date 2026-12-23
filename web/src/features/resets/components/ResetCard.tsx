import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { IconArrowRight } from '@/components/ui/icons';
import { manageAccountLink } from '@/features/dashboard/model/links';
import { useEmailMask } from '@/hooks/useEmailMask';
import type { ResetChoiceUpdate } from '@/services/api/resets';
import { accountName, formatPercent, formatWhen, type ShownGrant } from '../model';
import { GrantChoiceControl } from './GrantChoiceControl';
import styles from '../ResetsPage.module.scss';

interface ResetCardProps {
  provider: string;
  shown: ShownGrant;
  /** The plan would spend this reset first. */
  nextUp: boolean;
  busy: boolean;
  onChoice: (update: ResetChoiceUpdate) => void;
  now: number;
}

/** One reset's row: what it gives back, when it expires, its choice, and a link to use it by hand. */
export function ResetCard({ provider, shown, nextUp, busy, onChoice, now }: ResetCardProps) {
  const { t } = useTranslation();
  const { mask } = useEmailMask();
  const { account, grant } = shown;
  const owner = mask(accountName(account, t));
  const kindName = t(`resets.kind_name.${grant.kind}`);
  const expires = formatWhen(grant.endsAt, now);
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
          {grant.resetsLeft !== null && (
            <span className={styles.left}>{t('resets.left', { count: grant.resetsLeft })}</span>
          )}
          {nextUp && (
            <span className={`${styles.tag} ${styles.tagWarning}`}>{t('resets.next_up')}</span>
          )}
          {grant.atRisk && (
            <span className={`${styles.tag} ${styles.tagDanger}`}>{t('resets.at_risk')}</span>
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
          <dt>{t('resets.expires')}</dt>
          <dd>
            {expires ? (
              <>
                {expires.relative}
                <span className={styles.subline}>{expires.absolute}</span>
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
            authIndex={account.authIndex}
            grant={grant}
            name={kindName}
            accountName={owner}
            busy={busy}
            onChoice={onChoice}
            now={now}
          />
        ) : (
          <p className={styles.note}>{t('resets.manual_only')}</p>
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
