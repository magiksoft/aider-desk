import { useEffect, useState } from 'react';
import { usePluginData } from '@docusaurus/useGlobalData';
import Link from '@docusaurus/Link';
import type { Release } from '../../plugins/releases';
import { AppleIcon, WindowsIcon, LinuxIcon, DownloadIcon } from './Icons';
import { captureLandingEvent } from '../lib/posthog';
import base from '../pages/index.module.css';
import styles from './DownloadSection.module.css';

const icons = { macOS: AppleIcon, Windows: WindowsIcon, Linux: LinuxIcon };

export const DownloadSection = () => {
  const { tag, downloads } = usePluginData('desktop-releases') as Release;
  const [platform, setPlatform] = useState('');

  useEffect(() => {
    const ua = navigator.userAgent;
    if (/Mobile|Android|iPhone|iPad/.test(ua)) return;
    if (ua.includes('Windows')) setPlatform('Windows');
    else if (ua.includes('Macintosh') && navigator.maxTouchPoints < 2) setPlatform('macOS');
    else if (ua.includes('Linux')) setPlatform('Linux');
  }, []);

  const handleGitHubReleaseClick = () => captureLandingEvent('landing-download-clicked', { source: 'github' });

  return (
    <section id="download" className={styles.section} aria-labelledby="download-title">
      <div className={base.wrap}>
        <div className={base.label}>Download AiderDesk {tag}</div>
        <h2 id="download-title">Start with one task.</h2>
        <p>
          Open a project, choose a model and ask the agent to explain a part of the code you’ve never worked on. No extensions
          required.
        </p>
        {downloads.length > 0 && (
          <div className={styles.platforms}>
            {downloads.map(({ platform: name, links }) => {
              const Icon = icons[name as keyof typeof icons];
              return (
                <div key={name} className={styles.platform}>
                  <h3>
                    <Icon size={22} />
                    {name}
                    {platform === name && <small>Your OS</small>}
                  </h3>
                  <div className={styles.links}>
                    {links.map(({ label, href }) => {
                      const handleDownloadClick = () =>
                        captureLandingEvent('landing-download-clicked', { platform: name, installer: label });
                      return (
                        <a key={href} href={href} aria-label={`Download AiderDesk for ${name}: ${label}`} onClick={handleDownloadClick}>
                          <DownloadIcon size={15} />
                          {label}
                        </a>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <div className={styles.guides}>
          <a
            className={downloads.length ? base.link : base.primary}
            href="https://github.com/magiksoft/aider-desk/releases/latest"
            onClick={handleGitHubReleaseClick}
          >
            View release on GitHub ↗
          </a>
          <Link to="/docs/getting-started/installation">Installation guide</Link>
          <Link to="/docs/getting-started/quick-start">First task walkthrough</Link>
        </div>
        <div className={styles.server}>
          Prefer a browser? Run the server with <Link to="/docs/advanced/npm-cli">npm or npx</Link> or{' '}
          <Link to="/docs/advanced/docker">Docker</Link>.
        </div>
      </div>
    </section>
  );
};
