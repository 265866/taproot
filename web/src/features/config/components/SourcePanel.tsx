import { Suspense, lazy } from 'react';
import { useTranslation } from 'react-i18next';
import { IconButton, IconChevronDown, IconChevronUp, IconSearch, SearchField } from 'pergola';
import { BlockedGroup } from '@/features/routing/components/BlockedGroup';
import type { UseSourceSearchResult } from '../hooks/useSourceSearch';
import styles from './SourcePanel.module.scss';

const LazyConfigSourceEditor = lazy(() => import('./ConfigSourceEditor'));

export type SourceSearchBarProps = {
  search: UseSourceSearchResult;
  disabled: boolean;
};

/** 源码模式的搜索条：占据工具栏行的搜索槽位（与可视化模式的字段搜索同位置）。 */
export function SourceSearchBar({ search, disabled }: SourceSearchBarProps) {
  const { t } = useTranslation();
  const {
    searchQuery,
    searchResults,
    lastSearchedQuery,
    handleSearchChange,
    executeSearch,
    handleSearchKeyDown,
    handlePrevMatch,
    handleNextMatch,
  } = search;
  const searched = Boolean(searchQuery) && lastSearchedQuery === searchQuery;
  const noMatch = !searched || searchResults.total === 0;

  return (
    <div className={styles.searchBar}>
      <div className={styles.searchField}>
        <BlockedGroup blocked={disabled}>
          <SearchField
            label={t('config_management.search_placeholder')}
            value={searchQuery}
            onChange={handleSearchChange}
            onKeyDown={handleSearchKeyDown}
          />
        </BlockedGroup>
      </div>
      <span className={styles.searchCount} role="status">
        {searched
          ? searchResults.total > 0
            ? `${searchResults.current} / ${searchResults.total}`
            : t('config_management.search_no_results')
          : null}
      </span>
      <IconButton
        variant="secondary"
        icon={<IconSearch size={16} />}
        label={t('config_management.search_button')}
        onClick={() => executeSearch('next')}
        disabled={!searchQuery || disabled}
      />
      <IconButton
        variant="secondary"
        icon={<IconChevronUp size={16} />}
        label={t('config_management.search_prev')}
        onClick={handlePrevMatch}
        disabled={noMatch}
      />
      <IconButton
        variant="secondary"
        icon={<IconChevronDown size={16} />}
        label={t('config_management.search_next')}
        onClick={handleNextMatch}
        disabled={noMatch}
      />
    </div>
  );
}

export type SourcePanelProps = {
  search: UseSourceSearchResult;
  value: string;
  onChange: (value: string) => void;
  theme: 'light' | 'dark';
  editable: boolean;
};

/** YAML 源码编辑面板：lazy CodeMirror（含语法高亮/折叠/内置搜索快捷键）。 */
export function SourcePanel({ search, value, onChange, theme, editable }: SourcePanelProps) {
  const { t } = useTranslation();

  return (
    <div className={styles.editorWrapper}>
      <Suspense fallback={null}>
        <LazyConfigSourceEditor
          editorRef={search.editorRef}
          value={value}
          onChange={onChange}
          theme={theme}
          editable={editable}
          placeholder={t('config_management.editor_placeholder')}
        />
      </Suspense>
    </div>
  );
}
