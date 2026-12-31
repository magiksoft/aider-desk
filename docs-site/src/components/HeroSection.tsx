import { useRef } from 'react';
import { ArrowRightIcon, DownloadIcon } from './Icons';
import { captureLandingEvent } from '../lib/posthog';
import base from '../pages/index.module.css';
import styles from './HeroSection.module.css';

export const HeroSection = () => {
  const preview = useRef<HTMLDialogElement>(null);
  const showPreview = () => preview.current?.showModal();
  const closePreview = () => preview.current?.close();
  const handleDownloadClick = () => captureLandingEvent('landing-cta-clicked', { cta: 'download' });
  const handleWorkflowClick = () => captureLandingEvent('landing-cta-clicked', { cta: 'workflow' });

  return (
    <header className={styles.hero}>
      <div className={styles.intro}>
        <div className={base.label}>Open-source desktop IDE</div>
        <h1 className={styles.title}>
          Build software.
          <br />
          And a <em>better way</em> <span>to build it.</span>
        </h1>
        <p>
          Give AiderDesk’s built-in AI agent a task. Try what it builds, then turn the steps you keep repeating into reusable
          project commands.
        </p>
        <div className={base.actions}>
          <a className={base.primary} href="#download" onClick={handleDownloadClick}>
            <DownloadIcon /> Download AiderDesk
          </a>
          <a className={base.secondary} href="#workflow" onClick={handleWorkflowClick}>
            Explore the workspace <ArrowRightIcon />
          </a>
        </div>
        <small>Free for individuals · macOS, Windows &amp; Linux</small>
      </div>
      <div className={styles.workspace}>
        <button
          type="button"
          className={styles.preview}
          onClick={showPreview}
          aria-label="Enlarge AiderDesk workspace screenshot"
          aria-haspopup="dialog"
        >
          <picture>
            <source media="(max-width: 600px)" srcSet="/img/home/tasks.webp" />
            <img
              src="/img/home/desktop.webp"
              width="1919"
              height="1028"
              fetchPriority="high"
              alt="AiderDesk project tabs and tasks, with a side-by-side file diff on desktop"
            />
          </picture>
        </button>
      </div>
      <dialog ref={preview} className={styles.zoom} aria-label="AiderDesk workspace">
        <button type="button" onClick={closePreview}>
          Close ×
        </button>
        <img
          src="/img/home/desktop.webp"
          loading="lazy"
          alt="An agent editing CSS, with task states, a side-by-side diff and context files"
        />
      </dialog>
    </header>
  );
};
