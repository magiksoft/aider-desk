import { ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { NotHolyProvider } from '@common/agent';

import { Input } from '@/components/common/Input';
import { useEffectiveEnvironmentVariable } from '@/hooks/useEffectiveEnvironmentVariable';

type Props = {
  provider: NotHolyProvider;
  onChange: (updated: NotHolyProvider) => void;
};

export const NotHolyParameters = ({ provider, onChange }: Props) => {
  const { t } = useTranslation();

  const { apiKey } = provider;

  const { environmentVariable: notholyKeyEnv } = useEffectiveEnvironmentVariable('NOTHOLY_API_KEY');

  const handleApiKeyChange = (e: ChangeEvent<HTMLInputElement>) => {
    onChange({ ...provider, apiKey: e.target.value });
  };

  return (
    <div className="space-y-4">
      <div className="!mt-0 !mb-5">
        <a href="https://notholy.com/console/api-keys" target="_blank" rel="noopener noreferrer" className="text-sm text-info-light hover:underline">
          {t('notholy.getApiKeyLink')}
        </a>
      </div>
      <Input
        label={t('notholy.apiKey')}
        type="password"
        value={apiKey}
        onChange={handleApiKeyChange}
        placeholder={
          notholyKeyEnv
            ? t('settings.agent.envVarFoundPlaceholder', {
                source: notholyKeyEnv.source,
              })
            : t('settings.agent.envVarPlaceholder', {
                envVar: 'NOTHOLY_API_KEY',
              })
        }
      />
    </div>
  );
};
