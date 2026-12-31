import posthog from 'posthog-js';

const POSTHOG_HOST = 'https://eu.i.posthog.com';

let apiKey = '';

export const initLandingTelemetry = (key: string) => {
  apiKey = key;
};

export const captureLandingEvent = (event: string, properties?: Record<string, unknown>) => {
  if (typeof window === 'undefined' || !apiKey) return;
  if (!posthog.__loaded) {
    posthog.init(apiKey, {
      api_host: POSTHOG_HOST,
      autocapture: false,
      capture_pageview: false,
      disable_session_recording: true,
    });
  }
  posthog.capture(event, properties);
};
