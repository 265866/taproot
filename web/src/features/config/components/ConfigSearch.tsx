import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Combobox, type ComboboxOption } from 'pergola';
import {
  CONFIG_FIELD_SEARCH_INDEX,
  searchConfigFields,
  type ConfigFieldSearchEntry,
} from '../searchIndex';
import styles from './ConfigSearch.module.scss';

export type ConfigSearchProps = {
  disabled?: boolean;
  /** 用户选中结果：由页面切换 tab 并滚动/脉冲目标字段（useFieldJump）。 */
  onJump: (entry: ConfigFieldSearchEntry) => void;
};

/** The search ranks its own results, so the list shows them as they come. */
const ALL = () => true;

/**
 * 全局字段搜索（标签 / YAML 键名 / 关键词），键盘可导航。
 * 跳转后保留输入文本，只收起结果列表，便于继续调整查询。空查询列出全部字段。
 */
export function ConfigSearch({ disabled = false, onJump }: ConfigSearchProps) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const results = useMemo(
    () => (query.trim() ? searchConfigFields(query, t) : CONFIG_FIELD_SEARCH_INDEX),
    [query, t]
  );
  const options = useMemo<ComboboxOption[]>(
    () =>
      results.map((entry) => ({
        value: entry.fieldId,
        label: t(entry.labelKey),
        content: entry.qualifierKey ? (
          <>
            {t(entry.labelKey)} <span className={styles.qualifier}>{t(entry.qualifierKey)}</span>
          </>
        ) : undefined,
        hint: t(`config_management.visual.sections.${entry.sectionId}.title`),
      })),
    [results, t]
  );

  return (
    <div
      className={styles.search}
      onKeyDown={(event) => {
        // Enter without an arrow key takes the best match. On a marked result the field has used it.
        if (event.key !== 'Enter' || event.defaultPrevented || event.nativeEvent.isComposing)
          return;
        if (query.trim() && results.length > 0) onJump(results[0]);
      }}
    >
      <Combobox
        mode="free"
        label={t('config_management.visual.search.placeholder')}
        placeholder={t('config_management.visual.search.placeholder')}
        empty={t('config_management.visual.search.no_results')}
        value={query}
        onChange={setQuery}
        onPick={({ value }) => {
          // A pick writes its value into the field. What was typed stays instead.
          setQuery(query);
          const entry = results.find((result) => result.fieldId === value);
          if (entry) onJump(entry);
        }}
        options={options}
        filter={ALL}
        disabled={disabled}
      />
    </div>
  );
}
