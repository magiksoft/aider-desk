import { ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { ImpactRelayProvider } from '@common/agent';

import { Input } from '@/components/common/Input';
import { useEffectiveEnvironmentVariable } from '@/hooks/useEffectiveEnvironmentVariable';

type Props = {
  provider: ImpactRelayProvider;
  onChange: (updated: ImpactRelayProvider) => void;
};

export const ImpactRelayParameters = ({ provider, onChange }: Props) => {
  const { t } = useTranslation();

  const { apiKey } = provider;

  const { environmentVariable: impactRelayKeyEnv } = useEffectiveEnvironmentVariable('IMPACT_RELAY_API_KEY');

  const handleApiKeyChange = (e: ChangeEvent<HTMLInputElement>) => {
    onChange({ ...provider, apiKey: e.target.value });
  };

  return (
    <div className="space-y-4">
      <div className="!mt-0 !mb-5">
        <a href="https://impact-relay.com/api-keys" target="_blank" rel="noopener noreferrer" className="text-sm text-info-light hover:underline">
          {t('impactRelay.getApiKeyLink')}
        </a>
      </div>
      <Input
        label={t('impactRelay.apiKey')}
        type="password"
        value={apiKey}
        onChange={handleApiKeyChange}
        placeholder={
          impactRelayKeyEnv
            ? t('settings.agent.envVarFoundPlaceholder', {
                source: impactRelayKeyEnv.source,
              })
            : t('settings.agent.envVarPlaceholder', {
                envVar: 'IMPACT_RELAY_API_KEY',
              })
        }
      />
    </div>
  );
};
