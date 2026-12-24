import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';
// Import your translation files
import en from '@common/locales/en.json';
import de from '@common/locales/de.json';
import zh from '@common/locales/zh.json';
import ru from '@common/locales/ru.json';
import ko from '@common/locales/ko.json';
import it from '@common/locales/it.json';
import es from '@common/locales/es.json';
import ar from '@common/locales/ar.json';

export const SUPPORTED_LANGUAGES = {
  en: {
    label: 'English',
    countryCode: 'US',
  },
  de: {
    label: 'Deutsch',
    countryCode: 'DE',
  },
  zh: {
    label: '简体中文',
    countryCode: 'CN',
  },
  ru: {
    label: 'Русский',
    countryCode: 'RU',
  },
  ko: {
    label: '한국어',
    countryCode: 'KR',
  },
  it: {
    label: 'Italiano',
    countryCode: 'IT',
  },
  es: {
    label: 'Español',
    countryCode: 'ES',
  },
  ar: {
    label: 'العربية',
    countryCode: 'EG',
  },
};

// Expose the active language on <html> so styles can use :lang(), see the Arabic rules in main.css
i18n.on('languageChanged', (language) => {
  document.documentElement.lang = language;
});

// eslint-disable-next-line import/no-named-as-default-member
void i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources: {
      en: { translation: en },
      de: { translation: de },
      zh: { translation: zh },
      ru: { translation: ru },
      ko: { translation: ko },
      it: { translation: it },
      es: { translation: es },
      ar: { translation: ar },
    },
    fallbackLng: 'en',
    interpolation: {
      escapeValue: false,
    },
  });

export default i18n;
