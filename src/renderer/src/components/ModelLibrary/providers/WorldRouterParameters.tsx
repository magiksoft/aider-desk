import { ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { WorldRouterProvider } from '@common/agent';

import { Input } from '@/components/common/Input';
import { useEffectiveEnvironmentVariable } from '@/hooks/useEffectiveEnvironmentVariable';

type Props = {
  provider: WorldRouterProvider;
  onChange: (updated: WorldRouterProvider) => void;
};

export const WorldRouterParameters = ({ provider, onChange }: Props) => {
  const { t } = useTranslation();

  const { apiKey } = provider;

  const { environmentVariable: worldRouterKeyEnv } = useEffectiveEnvironmentVariable('WORLDROUTER_API_KEY');

  const handleApiKeyChange = (e: ChangeEvent<HTMLInputElement>) => {
    onChange({ ...provider, apiKey: e.target.value });
  };

  return (
    <div className="space-y-4">
      <div className="!mt-0 !mb-5">
        <a href="https://router.worldclaw.ai/" target="_blank" rel="noopener noreferrer" className="text-sm text-info-light hover:underline">
          {t('worldrouter.getApiKeyLink')}
        </a>
      </div>
      <Input
        label={t('worldrouter.apiKey')}
        type="password"
        value={apiKey}
        onChange={handleApiKeyChange}
        placeholder={
          worldRouterKeyEnv
            ? t('settings.agent.envVarFoundPlaceholder', {
                source: worldRouterKeyEnv.source,
              })
            : t('settings.agent.envVarPlaceholder', {
                envVar: 'WORLDROUTER_API_KEY',
              })
        }
      />
    </div>
  );
};
