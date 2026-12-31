import Link from '@docusaurus/Link';
import { DownloadIcon } from './Icons';
import { captureLandingEvent } from '../lib/posthog';
import base from '../pages/index.module.css';
import styles from './CtaSection.module.css';

export const CtaSection = () => {
  const handleDownloadClick = () => captureLandingEvent('landing-cta-clicked', { cta: 'download' });
  const handleDocsClick = () => captureLandingEvent('landing-cta-clicked', { cta: 'docs' });

  return (
    <section className={styles.cta}>
      <h2>What do you keep doing by hand?</h2>
      <p>
        Tell us on <a href="https://discord.com/invite/dyM3G9nTe4">Discord</a> or{' '}
        <a href="https://github.com/magiksoft/aider-desk/issues">share an idea on GitHub</a>.
      </p>
      <div className={base.actions}>
        <a className={base.primary} href="#download" onClick={handleDownloadClick}>
          <DownloadIcon /> Download AiderDesk
        </a>
        <Link className={base.secondary} to="/docs" onClick={handleDocsClick}>
          Read the docs
        </Link>
      </div>
    </section>
  );
};
