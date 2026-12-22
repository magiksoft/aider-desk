import { useState } from 'react';
import Link from '@docusaurus/Link';
import { ArrowRightIcon, CopyIcon, TerminalIcon } from './Icons';
import base from '../pages/index.module.css';
import styles from './ExtensionStory.module.css';

const prompt =
  'Make me a /run-dev command that starts the app from this task’s worktree on a free port. Leave the copy I’m using running.';

export const ExtensionStory = () => {
  const [copyLabel, setCopyLabel] = useState('Copy prompt');
  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopyLabel('Copied');
    } catch {
      setCopyLabel('Select the prompt to copy it');
    }
  };

  return (
    <section id="create-with-ai" className={styles.story} aria-labelledby="extension-title">
      <div className={base.wrap}>
        <div className={base.label}>Create with AI</div>
        <h2 id="extension-title">
          The first time, describe it.
          <br />
          Next time, type <code>/run-dev</code>
        </h2>
        <div className={base.split}>
          <div>
            <p>Find the worktree. Check which port is free. Start another copy of the app. You’ve done it three times today.</p>
            <p>
              Choose <strong>Create with AI</strong> in Extensions, select this project and describe the command you want. Review
              the extension the agent writes and test it.
            </p>
            <p>Now open your next task. The command is already there.</p>
            <Link className={base.link} to="/extensions">
              Browse ready-made extensions <ArrowRightIcon />
            </Link>
          </div>
          <figure className={styles.recipe}>
            <figcaption>
              Project extension
              <button type="button" onClick={copyPrompt} aria-live="polite">
                <CopyIcon size={15} />
                {copyLabel}
              </button>
            </figcaption>
            <blockquote>“{prompt}”</blockquote>
            <div className={styles.command}>
              <TerminalIcon /> /run-dev<span>Next task</span>
            </div>
          </figure>
        </div>
        <div className={styles.tools}>
          <div>
            <h3>Skills &amp; subagents</h3>
            <p>
              Save your team’s review checklist as a <Link to="/docs/agent-mode/skills">skill</Link>. Delegate a focused
              investigation to a <Link to="/docs/agent-mode/subagents">subagent</Link> with its own tools and context.
            </p>
          </div>
          <div>
            <h3>MCP &amp; custom workflows</h3>
            <p>
              Connect your issue tracker through <Link to="/docs/agent-mode/mcp-servers">MCP</Link>. Build a{' '}
              <Link to="/docs/extensions/creating-extensions">project command</Link> that scopes a ticket, updates Jira and waits
              for your approval before implementation.
            </p>
          </div>
          <div>
            <h3>Editors &amp; automation</h3>
            <p>
              Sync open files from <Link to="/docs/integrations/ide-integration">VS Code or JetBrains</Link>, use AiderDesk from
              an <Link to="/docs/advanced/acp">ACP client</Link>, or trigger tasks from a script with the{' '}
              <Link to="/docs/integrations/rest-api">REST API</Link>.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
};
