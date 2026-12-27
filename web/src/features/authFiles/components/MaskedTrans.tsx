import { Trans } from 'react-i18next';
import { useEmailMask } from '@/hooks/useEmailMask';

/**
 * A translated sentence with `<code>` parts. Pergola masks the texts it is given but not the inside of
 * an element, so this masks the values itself, each time it is drawn.
 */
export function MaskedTrans({
  i18nKey,
  values,
}: {
  i18nKey: string;
  values: Record<string, string>;
}) {
  const { mask } = useEmailMask();
  const masked = Object.fromEntries(
    Object.entries(values).map(([name, value]) => [name, mask(value)])
  );
  return <Trans i18nKey={i18nKey} values={masked} components={{ code: <code /> }} />;
}
