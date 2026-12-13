import { ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { AtmoRouterProvider } from '@common/agent';

import { Input } from '@/components/common/Input';
import { useEffectiveEnvironmentVariable } from '@/hooks/useEffectiveEnvironmentVariable';

type Props = {
  provider: AtmoRouterProvider;
  onChange: (updated: AtmoRouterProvider) => void;
};

export const AtmoRouterParameters = ({ provider, onChange }: Props) => {
  const { t } = useTranslation();

  const { apiKey } = provider;

  const { environmentVariable: atmoRouterKeyEnv } = useEffectiveEnvironmentVariable('ATMOROUTER_API_KEY');

  const handleApiKeyChange = (e: ChangeEvent<HTMLInputElement>) => {
    onChange({ ...provider, apiKey: e.target.value });
  };

  return (
    <div className="space-y-4">
      <div className="!mt-0 !mb-5">
        <a href="https://atmorouter.dev/dashboard/keys" target="_blank" rel="noopener noreferrer" className="text-sm text-info-light hover:underline">
          {t('atmoRouter.getApiKeyLink')}
        </a>
      </div>
      <Input
        label={t('atmoRouter.apiKey')}
        type="password"
        value={apiKey}
        onChange={handleApiKeyChange}
        placeholder={
          atmoRouterKeyEnv
            ? t('settings.agent.envVarFoundPlaceholder', {
                source: atmoRouterKeyEnv.source,
              })
            : t('settings.agent.envVarPlaceholder', {
                envVar: 'ATMOROUTER_API_KEY',
              })
        }
      />
    </div>
  );
};
