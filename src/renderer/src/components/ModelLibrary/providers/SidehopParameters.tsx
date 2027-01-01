import { ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { SidehopProvider } from '@common/agent';

import { Input } from '@/components/common/Input';
import { useEffectiveEnvironmentVariable } from '@/hooks/useEffectiveEnvironmentVariable';

type Props = {
  provider: SidehopProvider;
  onChange: (updated: SidehopProvider) => void;
};

export const SidehopParameters = ({ provider, onChange }: Props) => {
  const { t } = useTranslation();

  const { apiKey } = provider;

  const { environmentVariable: sidehopKeyEnv } = useEffectiveEnvironmentVariable('SIDEHOP_API_KEY');

  const handleApiKeyChange = (e: ChangeEvent<HTMLInputElement>) => {
    onChange({ ...provider, apiKey: e.target.value });
  };

  return (
    <div className="space-y-4">
      <div className="!mt-0 !mb-5">
        <a href="https://sidehop.com/dashboard/settings/keys/" target="_blank" rel="noopener noreferrer" className="text-sm text-info-light hover:underline">
          {t('sidehop.getApiKeyLink')}
        </a>
      </div>
      <Input
        label={t('sidehop.apiKey')}
        type="password"
        value={apiKey}
        onChange={handleApiKeyChange}
        placeholder={
          sidehopKeyEnv
            ? t('settings.agent.envVarFoundPlaceholder', {
                source: sidehopKeyEnv.source,
              })
            : t('settings.agent.envVarPlaceholder', {
                envVar: 'SIDEHOP_API_KEY',
              })
        }
      />
    </div>
  );
};
