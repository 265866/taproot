import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Tabs } from 'pergola';
import { CONFIG_TAB_ICONS, CONFIG_TAB_IDS, type ConfigTabId } from '../constants';

export type ConfigTabsProps = {
  active: ConfigTabId;
  /** 每 tab 校验错误数（uiState.countSectionErrors 的产物），>0 显示失败色徽章。 */
  errorCounts: Partial<Record<ConfigTabId, number>>;
  /** 有待保存修改的 tabs（uiState.resolveDirtyTabs 的产物），显示脏点。 */
  dirtyTabs: ReadonlySet<ConfigTabId>;
  /** Why no other tab can be opened right now, such as while a save runs. */
  blockedReason?: string;
  onChange: (id: ConfigTabId) => void;
  /** The active tab's section. */
  children: ReactNode;
};

/** 分区 tabs：图标 + 标签 + 错误徽章 + 脏点。「常用」是首 tab。 */
export function ConfigTabs({
  active,
  errorCounts,
  dirtyTabs,
  blockedReason,
  onChange,
  children,
}: ConfigTabsProps) {
  const { t } = useTranslation();
  return (
    <Tabs
      label={t('config_management.title')}
      current={active}
      onChange={(id) => onChange(id as ConfigTabId)}
      tabs={CONFIG_TAB_IDS.map((id) => {
        const Icon = CONFIG_TAB_ICONS[id];
        const errors = errorCounts[id] ?? 0;
        return {
          id,
          label: t(`config_management.visual.sections.${id}.title`),
          icon: <Icon size={15} />,
          badge:
            errors > 0
              ? {
                  kind: 'count',
                  count: errors,
                  label: t('config_management.meta_errors', { count: errors }),
                  tone: 'danger',
                }
              : undefined,
          dirty: dirtyTabs.has(id),
          disabledReason: id === active ? undefined : blockedReason,
        };
      })}
    >
      {children}
    </Tabs>
  );
}
