import { ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { TrustedRouterProvider } from '@common/agent';

import { Input } from '@/components/common/Input';
import { useEffectiveEnvironmentVariable } from '@/hooks/useEffectiveEnvironmentVariable';

type Props = {
  provider: TrustedRouterProvider;
  onChange: (updated: TrustedRouterProvider) => void;
};

export const TrustedRouterParameters = ({ provider, onChange }: Props) => {
  const { t } = useTranslation();

  const { apiKey } = provider;

  const { environmentVariable: trustedRouterKeyEnv } = useEffectiveEnvironmentVariable('TRUSTEDROUTER_API_KEY');

  const handleApiKeyChange = (e: ChangeEvent<HTMLInputElement>) => {
    onChange({ ...provider, apiKey: e.target.value });
  };

  return (
    <div className="space-y-4">
      <div className="!mt-0 !mb-5">
        <a href="https://trustedrouter.com/console/api-keys" target="_blank" rel="noopener noreferrer" className="text-sm text-info-light hover:underline">
          {t('trustedRouter.getApiKeyLink')}
        </a>
      </div>
      <Input
        label={t('trustedRouter.apiKey')}
        type="password"
        value={apiKey}
        onChange={handleApiKeyChange}
        placeholder={
          trustedRouterKeyEnv
            ? t('settings.agent.envVarFoundPlaceholder', {
                source: trustedRouterKeyEnv.source,
              })
            : t('settings.agent.envVarPlaceholder', {
                envVar: 'TRUSTEDROUTER_API_KEY',
              })
        }
      />
    </div>
  );
};
