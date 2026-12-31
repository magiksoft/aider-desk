import { useEffect } from 'react';
import useDocusaurusContext from '@docusaurus/useDocusaurusContext';
import { captureLandingEvent, initLandingTelemetry } from '../lib/posthog';

export const PostHogPageView = () => {
  const { siteConfig } = useDocusaurusContext();

  useEffect(() => {
    const posthogApiKey = (siteConfig.customFields as { posthogApiKey?: string } | undefined)?.posthogApiKey;
    initLandingTelemetry(posthogApiKey ?? '');
    captureLandingEvent('landing-page-viewed');
  }, [siteConfig.customFields]);

  return null;
};
