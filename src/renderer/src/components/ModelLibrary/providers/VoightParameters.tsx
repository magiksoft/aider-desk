import { ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { VoightProvider } from '@common/agent';

import { Input } from '@/components/common/Input';
import { useEffectiveEnvironmentVariable } from '@/hooks/useEffectiveEnvironmentVariable';

type Props = {
  provider: VoightProvider;
  onChange: (updated: VoightProvider) => void;
};

export const VoightParameters = ({ provider, onChange }: Props) => {
  const { t } = useTranslation();

  const { apiKey } = provider;

  const { environmentVariable: voightKeyEnv } = useEffectiveEnvironmentVariable('VOIGHT_API_KEY');

  const handleApiKeyChange = (e: ChangeEvent<HTMLInputElement>) => {
    onChange({ ...provider, apiKey: e.target.value });
  };

  return (
    <div className="space-y-4">
      <div className="!mt-0 !mb-5">
        <a href="https://dashboard.voight.xyz/keys" target="_blank" rel="noopener noreferrer" className="text-sm text-info-light hover:underline">
          {t('voight.getApiKeyLink')}
        </a>
      </div>
      <Input
        label={t('voight.apiKey')}
        type="password"
        value={apiKey}
        onChange={handleApiKeyChange}
        placeholder={
          voightKeyEnv
            ? t('settings.agent.envVarFoundPlaceholder', {
                source: voightKeyEnv.source,
              })
            : t('settings.agent.envVarPlaceholder', {
                envVar: 'VOIGHT_API_KEY',
              })
        }
      />
    </div>
  );
};
