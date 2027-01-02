import { ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { InferProvider } from '@common/agent';

import { Input } from '@/components/common/Input';
import { useEffectiveEnvironmentVariable } from '@/hooks/useEffectiveEnvironmentVariable';

type Props = {
  provider: InferProvider;
  onChange: (updated: InferProvider) => void;
};

export const InferParameters = ({ provider, onChange }: Props) => {
  const { t } = useTranslation();

  const { apiKey } = provider;

  const { environmentVariable: inferKeyEnv } = useEffectiveEnvironmentVariable('INFER_API_KEY');

  const handleApiKeyChange = (e: ChangeEvent<HTMLInputElement>) => {
    onChange({ ...provider, apiKey: e.target.value });
  };

  return (
    <div className="space-y-4">
      <div className="!mt-0 !mb-5">
        <a href="https://infer.flow7.org/app#/keys" target="_blank" rel="noopener noreferrer" className="text-sm text-info-light hover:underline">
          {t('infer.getApiKeyLink')}
        </a>
      </div>
      <Input
        label={t('infer.apiKey')}
        type="password"
        value={apiKey}
        onChange={handleApiKeyChange}
        placeholder={
          inferKeyEnv
            ? t('settings.agent.envVarFoundPlaceholder', {
                source: inferKeyEnv.source,
              })
            : t('settings.agent.envVarPlaceholder', {
                envVar: 'INFER_API_KEY',
              })
        }
      />
    </div>
  );
};
