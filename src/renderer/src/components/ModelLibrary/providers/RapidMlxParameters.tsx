import { ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { RapidMlxProvider } from '@common/agent';

import { Input } from '@/components/common/Input';
import { useEffectiveEnvironmentVariable } from '@/hooks/useEffectiveEnvironmentVariable';

type Props = {
  provider: RapidMlxProvider;
  onChange: (updated: RapidMlxProvider) => void;
};

export const RapidMlxParameters = ({ provider, onChange }: Props) => {
  const { t } = useTranslation();

  const baseUrl = provider.baseUrl || '';

  const { environmentVariable: rapidMlxBaseEnv } = useEffectiveEnvironmentVariable('RAPID_MLX_API_BASE');

  const handleBaseUrlChange = (e: ChangeEvent<HTMLInputElement>) => {
    onChange({ ...provider, baseUrl: e.target.value });
  };

  return (
    <div className="space-y-2">
      <Input
        label={t('rapidMlx.baseUrl')}
        type="text"
        value={baseUrl}
        onChange={handleBaseUrlChange}
        placeholder={rapidMlxBaseEnv ? t('settings.agent.envVarFoundPlaceholder', { source: rapidMlxBaseEnv.source }) : t('rapidMlx.baseUrlPlaceholder')}
      />
    </div>
  );
};
