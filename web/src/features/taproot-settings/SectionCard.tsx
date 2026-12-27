import { type FormEventHandler, type ReactNode, type Ref } from 'react';
import { Button, Callout, Card } from 'pergola';
import { useTranslation } from 'react-i18next';
import styles from './TaprootSettingsPage.module.scss';

/** A card that is a form, with Reset and Save under its fields. */
export function SectionCard({
  title,
  titleRef,
  description,
  error,
  saving,
  blocked,
  onReset,
  onSubmit,
  actions,
  children,
}: {
  title: string;
  /** Given when the page was opened for this section: its heading takes focus. */
  titleRef?: Ref<HTMLSpanElement>;
  description: ReactNode;
  error: string;
  saving: boolean;
  /** Reset and Save have nothing to do, or something else is running. */
  blocked: { reset: boolean; save: boolean };
  onReset: () => void;
  onSubmit: FormEventHandler<HTMLFormElement>;
  /** Buttons before Reset, at the start of the line. */
  actions?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <form aria-label={title} onSubmit={onSubmit} autoComplete="off">
      <Card
        as="div"
        headingLevel={2}
        title={
          <span ref={titleRef} className={styles.heading} tabIndex={titleRef ? -1 : undefined}>
            {title}
          </span>
        }
        subtitle={description}
        footer={
          <div className={styles.actions}>
            {actions ? <div className={styles.leading}>{actions}</div> : null}
            <Button variant="ghost" size="sm" onClick={onReset} disabled={blocked.reset}>
              {t('taproot_settings.reset')}
            </Button>
            <Button type="submit" variant="primary" size="sm" busy={saving} disabled={blocked.save}>
              {t('taproot_settings.save')}
            </Button>
          </div>
        }
      >
        <div className={styles.fields}>
          {children}
          {error && <Callout tone="danger">{error}</Callout>}
        </div>
      </Card>
    </form>
  );
}
