import { useTranslation } from 'react-i18next';
import { SegmentedControl } from 'pergola';
import { BlockedGroup } from '@/features/routing/components/BlockedGroup';
import type { ConfigEditorMode } from '../constants';

export type ModeSwitchProps = {
  mode: ConfigEditorMode;
  disabled?: boolean;
  onChange: (mode: ConfigEditorMode) => void;
};

/**
 * 可视化 / 源码切换。源码模式是整份文档的另一种表示（不是又一个分区），所以它不进 tabs。
 * 切换会物化草稿，也可能被拒绝，所以方向键只移动焦点，Space / Enter 才切换。
 */
export function ModeSwitch({ mode, disabled = false, onChange }: ModeSwitchProps) {
  const { t } = useTranslation();

  return (
    <BlockedGroup blocked={disabled}>
      <SegmentedControl
        label={t('config_management.mode.label')}
        arrows="focus"
        value={mode}
        onChange={onChange}
        options={[
          { value: 'visual', label: t('config_management.mode.visual') },
          { value: 'source', label: t('config_management.mode.source') },
        ]}
      />
    </BlockedGroup>
  );
}
