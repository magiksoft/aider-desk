import { ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { HopscotchProvider } from '@common/agent';
import { RiInformationLine } from 'react-icons/ri';

import { Input } from '@/components/common/Input';
import { useEffectiveEnvironmentVariable } from '@/hooks/useEffectiveEnvironmentVariable';

type Props = {
  provider: HopscotchProvider;
  onChange: (updated: HopscotchProvider) => void;
};

export const HopscotchParameters = ({ provider, onChange }: Props) => {
  const { t } = useTranslation();

  const { apiKey } = provider;

  const { environmentVariable: hopscotchKeyEnv } = useEffectiveEnvironmentVariable('HOPSCOTCH_API_KEY');

  const handleApiKeyChange = (e: ChangeEvent<HTMLInputElement>) => {
    onChange({ ...provider, apiKey: e.target.value });
  };

  return (
    <div className="space-y-4">
      <div className="!mt-0 !mb-5">
        <a href="https://go.tryhopscotch.ai/aiderdesk" target="_blank" rel="noopener noreferrer" className="text-sm text-info-light hover:underline">
          {t('hopscotch.getApiKeyLink')}
        </a>
      </div>
      <div className="flex items-start gap-2 p-3 rounded-lg bg-info-subtle border border-info-light-emphasis">
        <RiInformationLine className="w-4 h-4 text-info-lightest flex-shrink-0 mt-[1px]" />
        <p className="text-xs text-info-lightest">{t('hopscotch.affiliateDisclosure')}</p>
      </div>
      <Input
        label={t('hopscotch.apiKey')}
        type="password"
        value={apiKey}
        onChange={handleApiKeyChange}
        placeholder={
          hopscotchKeyEnv
            ? t('settings.agent.envVarFoundPlaceholder', {
                source: hopscotchKeyEnv.source,
              })
            : t('settings.agent.envVarPlaceholder', {
                envVar: 'HOPSCOTCH_API_KEY',
              })
        }
      />
    </div>
  );
};
