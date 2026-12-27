import { useTranslation } from 'react-i18next';
import { Progress } from 'pergola';

export function LoadingBar() {
  const { t } = useTranslation();
  return <Progress size="sm" value={null} label={t('common.loading')} />;
}
