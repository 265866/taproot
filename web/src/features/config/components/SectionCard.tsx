import type { ReactNode } from 'react';
import { Section } from 'pergola';
import styles from './SectionCard.module.scss';

export type SectionCardProps = {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
};

/** 分区：标题 + 说明 + 自然高度的设置组。 */
export function SectionCard({ icon, title, description, children }: SectionCardProps) {
  return (
    <Section icon={icon} title={title} caption={description} frame="none">
      <div className={styles.content}>{children}</div>
    </Section>
  );
}
