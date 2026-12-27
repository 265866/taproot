import type { TFunction } from 'i18next';
import { Menu, type MenuEntry } from 'pergola';
import type { ContextMenuState } from './ModelMappingDiagramTypes';
import styles from './ModelMappingDiagram.module.scss';

interface DiagramContextMenuProps {
  contextMenu: ContextMenuState | null;
  t: TFunction;
  onRequestClose: () => void;
  onAddAlias: () => void;
  onRenameAlias: (alias: string) => void;
  onOpenAliasSettings: (alias: string) => void;
  onDeleteAlias: (alias: string) => void;
  onEditProvider: (provider: string) => void;
  onDeleteProvider: (provider: string) => void;
  onOpenSourceSettings: (sourceId: string) => void;
}

/** The menu of a right click. It opens from a point, so its trigger is an empty spot there. */
export function DiagramContextMenu({
  contextMenu,
  t,
  onRequestClose,
  onAddAlias,
  onRenameAlias,
  onOpenAliasSettings,
  onDeleteAlias,
  onEditProvider,
  onDeleteProvider,
  onOpenSourceSettings,
}: DiagramContextMenuProps) {
  if (!contextMenu) return null;
  const { type, data, x, y } = contextMenu;

  let items: MenuEntry[];
  if (type === 'background') {
    items = [{ id: 'add', label: t('oauth_model_alias.diagram_add_alias'), onSelect: onAddAlias }];
  } else if (!data) {
    return null;
  } else if (type === 'alias') {
    items = [
      {
        id: 'rename',
        label: t('oauth_model_alias.diagram_rename'),
        onSelect: () => onRenameAlias(data),
      },
      {
        id: 'settings',
        label: t('oauth_model_alias.diagram_settings'),
        onSelect: () => onOpenAliasSettings(data),
      },
      {
        id: 'delete',
        label: t('oauth_model_alias.diagram_delete_alias'),
        danger: true,
        onSelect: () => onDeleteAlias(data),
      },
    ];
  } else if (type === 'provider') {
    items = [
      { id: 'edit', label: t('common.edit'), onSelect: () => onEditProvider(data) },
      {
        id: 'delete',
        label: t('oauth_model_alias.delete'),
        danger: true,
        onSelect: () => onDeleteProvider(data),
      },
    ];
  } else {
    items = [
      {
        id: 'settings',
        label: t('oauth_model_alias.diagram_settings'),
        onSelect: () => onOpenSourceSettings(data),
      },
    ];
  }

  return (
    <Menu
      key={`${type}-${data ?? ''}-${x}-${y}`}
      open
      onOpenChange={(open) => {
        if (!open) onRequestClose();
      }}
      align="start"
      label={t('oauth_model_alias.chart_title')}
      items={items}
      trigger={
        <button
          type="button"
          className={styles.menuPoint}
          style={{ top: y, left: x }}
          tabIndex={-1}
          aria-label={t('oauth_model_alias.chart_title')}
        />
      }
    />
  );
}
