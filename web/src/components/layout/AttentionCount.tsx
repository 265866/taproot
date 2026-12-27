import { useContext, useMemo, type ReactNode } from 'react';
import { AppShellContext } from 'pergola/src/layout/shell';

/**
 * Tells the phone's menu button how many things need the user. Pergola 0.1.2 adds up only the red
 * badges, takes no other number, and says nothing at all when there is no red one.
 */
export function AttentionCount({ count, children }: { count: number; children: ReactNode }) {
  const shell = useContext(AppShellContext);
  const value = useMemo(() => shell && { ...shell, attention: count }, [shell, count]);
  return <AppShellContext value={value}>{children}</AppShellContext>;
}
