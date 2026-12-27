import { useTranslation } from 'react-i18next';
import { MetaRow, StatusLabel, type Tone } from 'pergola';
import type { HeaderMetaSegment } from '../uiState';

const TONE: Record<HeaderMetaSegment['tone'], Tone> = {
  muted: 'neutral',
  warning: 'warning',
  error: 'danger',
  ok: 'ok',
};

/** The line of facts under the page's title, from uiState.buildHeaderMeta: how many settings, and their state. */
export function ConfigMeta({ meta }: { meta: HeaderMetaSegment[] }) {
  const { t } = useTranslation();
  return (
    <MetaRow>
      {meta.map((segment) => {
        const words =
          segment.count !== undefined
            ? t(segment.labelKey, { count: segment.count })
            : t(segment.labelKey);
        return segment.tone === 'muted' ? (
          <span key={segment.key}>{words}</span>
        ) : (
          <StatusLabel key={segment.key} tone={TONE[segment.tone]} look="dot">
            {words}
          </StatusLabel>
        );
      })}
    </MetaRow>
  );
}
