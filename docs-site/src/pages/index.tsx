import { PageMetadata } from '@docusaurus/theme-common';
import useBrokenLinks from '@docusaurus/useBrokenLinks';
import Layout from '@theme/Layout';
import { HeroSection } from '../components/HeroSection';
import { PostHogPageView } from '../components/PostHogPageView';
import { WorkflowSection } from '../components/WorkflowSection';
import { ExtensionStory } from '../components/ExtensionStory';
import { ProvidersSection } from '../components/ProvidersSection';
import { DownloadSection } from '../components/DownloadSection';
import { EarlyAccessSection } from '../components/EarlyAccessSection';
import { FaqSection } from '../components/FaqSection';
import { CtaSection } from '../components/CtaSection';
import styles from './index.module.css';

const Home = () => {
  const { collectAnchor } = useBrokenLinks();
  ['workflow', 'review', 'create-with-ai', 'download', 'early-access'].forEach(collectAnchor);

  return (
    <Layout
      title="Open-source desktop IDE with a built-in AI coding agent"
      description="Manage coding tasks across projects, review changes in Git worktrees and ask AiderDesk’s AI agent to turn repeated steps into reusable project commands."
      wrapperClassName={styles.page}
    >
      <PageMetadata image="/img/home/share.jpg" />
      <PostHogPageView />
      <main>
        <HeroSection />
        <WorkflowSection />
        <ProvidersSection />
        <ExtensionStory />
        <DownloadSection />
        <EarlyAccessSection />
        <FaqSection />
        <CtaSection />
      </main>
    </Layout>
  );
};

export default Home;
