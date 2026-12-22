import { useState } from 'react';
import Link from '@docusaurus/Link';
import { ArrowRightIcon } from './Icons';
import { ProductShot } from './ProductShot';
import base from '../pages/index.module.css';
import styles from './WorkflowSection.module.css';

const views = [
  {
    label: 'Projects',
    title: 'Switch projects while the agent works',
    text: 'Start a fix in one repository, then switch tabs to plan a feature in another. Each task keeps its own conversation, files, to-dos and costs.',
    src: '/img/home/projects.webp',
    alt: 'Project tabs above the task sidebar and a conversation about changes to a file',
    caption: 'Project tabs across the top. Tasks and their status on the left.',
    docs: '/docs/getting-started/managing-projects',
    link: 'Managing projects',
  },
  {
    label: 'Subtasks',
    title: 'Break a large task into smaller ones',
    text: 'Split a documentation update into writing, screenshots and review. Give each subtask its own context, or ask the agent to create and run subtasks for you.',
    src: '/img/features/subtasks-tree.png',
    alt: 'A documentation task expanded to show nested tasks marked In Progress or Ready for Review',
    caption: 'Expand a task to see which subtasks still need work.',
    docs: '/docs/agent-mode/managing-tasks',
    link: 'Organizing tasks',
  },
  {
    label: 'Git worktrees',
    title: 'Run two tasks in the same repository',
    text: 'Give each task a separate checkout and branch so agents can edit files in parallel. Merge, squash or apply the changes when you’re ready. Use Local mode to edit your current checkout directly.',
    src: '/img/features/worktree-merge-options.png',
    alt: 'Branch menu with merge, squash, apply changes, rebase and push actions',
    caption: 'Choose how to bring the worktree changes back into your branch.',
    docs: '/docs/features/git-worktrees',
    link: 'Working with Git worktrees',
  },
  {
    label: 'Memory',
    title: 'Remember decisions across tasks',
    text: 'Tell the agent why your project uses a particular test runner. With project memory and the agent’s memory tools enabled, it can save that decision and retrieve it in later tasks.',
    src: '/img/home/memory.webp',
    alt: 'The agent confirms that it stored a reusable outcome in project memory',
    caption: 'Expand a memory tool call to see what the agent saved.',
    docs: '/docs/agent-mode/memory',
    link: 'Setting up project memory',
  },
  {
    label: 'Agent profiles',
    title: 'Give each agent the right tools',
    text: 'Set up a reviewer that can read files but can’t edit them, and a coding agent that can implement fixes. Choose a model, instructions and tool permissions for each profile.',
    src: '/img/home/profiles.webp',
    alt: 'Agent profile settings with model, prompts, tools and subagents',
    caption: 'Define profiles for a single project or use them across projects.',
    docs: '/docs/agent-mode/agent-profiles',
    link: 'Configuring agent profiles',
  },
  {
    label: 'Extensions',
    title: 'Add tools to your workspace',
    text: 'Browse Git history, track provider quotas or let your agent test a web app in a browser. Install extensions for a single project or make them available across all your projects.',
    src: '/img/home/extensions.webp',
    alt: 'Available extensions in AiderDesk, with search, sorting, source filters and install buttons',
    caption: 'Find, enable and manage extensions in Settings → Extensions.',
    docs: '/extensions',
    link: 'Browse the marketplace',
  },
];

export const WorkflowSection = () => {
  const [active, setActive] = useState(views[0]);
  return (
    <section id="workflow" className={base.wrap} aria-labelledby="workflow-title">
      <div className={base.label}>Inside AiderDesk</div>
      <h2 id="workflow-title">Manage coding tasks across projects.</h2>
      <div className={styles.switcher} role="group" aria-label="Explore the workspace">
        {views.map((view) => {
          const select = () => setActive(view);
          return (
            <button type="button" key={view.label} aria-controls="workspace-view" aria-pressed={active === view} onClick={select}>
              {view.label}
            </button>
          );
        })}
      </div>
      <div className={styles.workspace} id="workspace-view" aria-live="polite" aria-atomic="true">
        <div>
          <h3>{active.title}</h3>
          <p>{active.text}</p>
          <Link className={base.link} to={active.docs}>
            {active.link} <ArrowRightIcon />
          </Link>
        </div>
        <ProductShot key={active.src} src={active.src} alt={active.alt} caption={active.caption} />
      </div>
      <div id="review" className={styles.review}>
        <div>
          <div className={base.label}>Code review</div>
          <h2>Review changes and request fixes.</h2>
          <p>
            Scan the files the agent touched. Select a line in the diff, explain what should change and send your comments back to
            the agent in one request.
          </p>
          <Link className={base.link} to="/docs/core/reviewing-changes">
            How inline review works <ArrowRightIcon />
          </Link>
        </div>
        <ProductShot
          src="/img/home/changes.webp"
          alt="Updated Files beside a side-by-side diff with an inline comment and the Request Changes button"
          caption="Select a line in the diff to leave instructions for the agent."
        />
      </div>
      <div className={styles.more}>
        <div>
          <h3>Try the result yourself</h3>
          <p>Run the app from the task’s worktree, test the change and ask for refinements before you merge.</p>
        </div>
        <div>
          <h3>Get a second opinion</h3>
          <p>
            The optional Run review extension starts a fresh subtask to check the changes against your request without inheriting
            the implementation chat.
          </p>
        </div>
      </div>
    </section>
  );
};
