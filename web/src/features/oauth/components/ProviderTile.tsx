import { useId } from 'react';
import { StatusDot, type Tone } from 'pergola';
import type { ProviderFlowState } from '../hooks/useOAuthFlows';
import { BrandGlyph } from './BrandGlyph';
import styles from './ProviderTile.module.scss';

const STATUS_TONE: Record<NonNullable<ProviderFlowState['status']>, Tone> = {
  waiting: 'neutral',
  success: 'ok',
  error: 'danger',
};

export interface ProviderTileProps {
  label: string;
  caption: string;
  icon: string;
  status?: ProviderFlowState['status'];
  statusLabel?: string;
  onOpen: () => void;
}

/**
 * One provider to sign in with. Its second line says how, and while a sign-in runs, how that goes,
 * so its progress shows with the dialog closed too.
 */
export function ProviderTile({
  label,
  caption,
  icon,
  status,
  statusLabel,
  onOpen,
}: ProviderTileProps) {
  const captionId = useId();
  return (
    <div className={styles.tile}>
      <span className={styles.glyph}>
        <BrandGlyph src={icon} size={20} />
      </span>
      <span className={styles.text}>
        <button
          type="button"
          className={styles.main}
          onClick={onOpen}
          aria-haspopup="dialog"
          aria-describedby={captionId}
        >
          {label}
        </button>
        <span className={styles.caption} id={captionId}>
          {status && statusLabel ? (
            <>
              <StatusDot tone={STATUS_TONE[status]} pulse={status === 'waiting'} /> {statusLabel}
            </>
          ) : (
            caption
          )}
        </span>
      </span>
    </div>
  );
}
