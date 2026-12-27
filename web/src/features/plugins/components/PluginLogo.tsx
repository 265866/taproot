import { useState } from 'react';
import { IconPlug } from '@/components/ui/icons';
import styles from './PluginLogo.module.scss';

/** A plugin's logo, or a plug when it has none or it does not load. Give it `key={src}`. */
export function PluginLogo({ src }: { src: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className={styles.logo} aria-hidden="true">
      {src && !failed ? (
        <img src={src} alt="" onError={() => setFailed(true)} />
      ) : (
        <IconPlug size={18} />
      )}
    </span>
  );
}
