import Link from '@docusaurus/Link';
import { clsx } from 'clsx';
import { ChevronDownIcon } from './Icons';
import base from '../pages/index.module.css';
import styles from './FaqSection.module.css';

const questions = [
  {
    question: 'Is AiderDesk just a GUI for Aider?',
    answer:
      'That’s how it started. Today AiderDesk has its own coding agent with built-in tools. You can use Agent mode without setting up the Aider CLI yourself. Aider-based modes are still available if you prefer them.',
  },
  {
    question: 'Do I have to switch IDEs?',
    answer:
      'No. Keep editing in your current IDE and use AiderDesk for a task, a review or a whole project. You decide how much to delegate.',
  },
  {
    question: 'What does it cost?',
    answer:
      'AiderDesk Desktop is free for individual developers and open source under Apache 2.0. With your own API keys you pay the provider directly, without an AiderDesk markup. Model charges and subscription limits still apply.',
  },
  {
    question: 'Do I need an API key? Can I use a subscription?',
    answer: (
      <>
        You can connect a local model, use a provider API key or connect a supported subscription. Some plans still require a key.{' '}
        <Link to="/docs/configuration/providers">Check your provider.</Link>
      </>
    ),
  },
  {
    question: 'Where does my code go?',
    answer:
      'AiderDesk works with files on your machine. Hosted models receive the prompts and code context sent to them. You can choose a local model instead. Tools and extensions can also connect to external services, so check what you enable.',
  },
  {
    question: 'Does every task get its own branch?',
    answer: (
      <>
        No. Local mode works in your current checkout. Worktree mode gives a task a separate checkout and branch. It separates Git
        changes; it isn’t a security sandbox. <Link to="/docs/features/git-worktrees">How worktrees work.</Link>
      </>
    ),
  },
  {
    question: 'Do I need to know TypeScript to create an extension?',
    answer:
      'You can start by describing what you do by hand. The agent can write the TypeScript and help explain it. Review and test the code before relying on it, just as you would with a change to your project.',
  },
  {
    question: 'Do I need Teams or Cloud?',
    answer: 'No. Both are ideas we’re exploring. Your desktop projects, tasks and extensions work without either service.',
  },
];

export const FaqSection = () => (
  <section className={clsx(base.wrap, styles.faq)} aria-labelledby="faq-title">
    <div>
      <div className={base.label}>FAQ</div>
      <h2 id="faq-title">Before you start.</h2>
    </div>
    <div>
      {questions.map(({ question, answer }) => (
        <details key={question}>
          <summary>
            {question}
            <ChevronDownIcon />
          </summary>
          <p>{answer}</p>
        </details>
      ))}
    </div>
  </section>
);
