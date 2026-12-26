import { useState } from 'react';
import { IconSidebarPlugins } from '@/components/ui/icons';
import styles from './MainLayout.module.scss';

/** A plugin's logo, or the plugin icon when it has none or it does not load. */
export function PluginIcon({ src }: { src: string }) {
  const [failed, setFailed] = useState(false);
  return src && !failed ? (
    <img className={styles.pluginIcon} src={src} alt="" onError={() => setFailed(true)} />
  ) : (
    <IconSidebarPlugins size={16} />
  );
}
