import { ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { AtlaraProvider } from '@common/agent';

import { Input } from '@/components/common/Input';
import { useEffectiveEnvironmentVariable } from '@/hooks/useEffectiveEnvironmentVariable';

type Props = {
  provider: AtlaraProvider;
  onChange: (updated: AtlaraProvider) => void;
};

export const AtlaraParameters = ({ provider, onChange }: Props) => {
  const { t } = useTranslation();

  const { apiKey } = provider;

  const { environmentVariable: atlaraKeyEnv } = useEffectiveEnvironmentVariable('ATLARA_API_KEY');

  const handleApiKeyChange = (e: ChangeEvent<HTMLInputElement>) => {
    onChange({ ...provider, apiKey: e.target.value });
  };

  return (
    <div className="space-y-4">
      <div className="!mt-0 !mb-5">
        <a href="https://cloud.atlara.ai/" target="_blank" rel="noopener noreferrer" className="text-sm text-info-light hover:underline">
          {t('atlara.getApiKeyLink')}
        </a>
      </div>
      <Input
        label={t('atlara.apiKey')}
        type="password"
        value={apiKey}
        onChange={handleApiKeyChange}
        placeholder={
          atlaraKeyEnv
            ? t('settings.agent.envVarFoundPlaceholder', {
                source: atlaraKeyEnv.source,
              })
            : t('settings.agent.envVarPlaceholder', {
                envVar: 'ATLARA_API_KEY',
              })
        }
      />
    </div>
  );
};
