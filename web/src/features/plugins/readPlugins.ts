import { pluginsApi } from '@/services/api/plugins';

let running: ReturnType<typeof pluginsApi.list> | null = null;

/**
 * The plugins, for what a page needs as it opens. The sidebar and Accounts both ask at that moment, and
 * take one answer. After a plugin has changed, call `pluginsApi.list` instead: a read that was
 * already on its way may not know of it.
 */
export function readPlugins() {
  running ??= pluginsApi.list().finally(() => {
    running = null;
  });
  return running;
}
