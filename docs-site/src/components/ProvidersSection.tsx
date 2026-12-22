import Link from '@docusaurus/Link';
import { ArrowRightIcon } from './Icons';
import { ProductShot } from './ProductShot';
import base from '../pages/index.module.css';
import styles from './ProvidersSection.module.css';

export const ProvidersSection = () => (
  <section className={base.wrap} aria-labelledby="models-title">
    <div className={base.label}>Models &amp; usage</div>
    <h2 id="models-title">Choose a model for each task.</h2>
    <div className={styles.options}>
      <div>
        <h3>Connect a provider</h3>
        <p>
          Bring your OpenAI, Anthropic, Gemini or OpenRouter API key, or sign in with a supported subscription. Switch models
          mid-task without starting a new conversation.
        </p>
      </div>
      <div>
        <h3>Run locally or on your own infrastructure</h3>
        <p>
          Connect Ollama, LM Studio or an OpenAI-compatible endpoint. You can also use Azure OpenAI, Amazon Bedrock or Google
          Vertex AI.
        </p>
      </div>
    </div>
    <Link className={base.link} to="/docs/configuration/providers">
      All providers and sign-in options <ArrowRightIcon />
    </Link>
    <div className={styles.gallery}>
      <ProductShot
        src="/img/home/providers.webp"
        alt="AiderDesk model library with local and hosted providers"
        caption="Browse available models by provider."
      />
      <ProductShot
        src="/img/home/usage.webp"
        alt="Usage dashboard showing token usage over time and the share used by each model"
        caption="Compare token use by model, project and date range."
      />
    </div>
    <div className={styles.details}>
      <div>
        <h3>Keep an eye on spending</h3>
        <p>
          See how much context a task is using and track estimated API costs where pricing is available.{' '}
          <Link to="/docs/features/usage-dashboard">Explore the usage dashboard.</Link>
        </p>
      </div>
      <div>
        <h3>Control what the agent can do</h3>
        <p>
          Set up <Link to="/docs/agent-mode/agent-profiles">agent profiles</Link> with different models, instructions and tools.
          Decide which commands can run automatically and which need your approval.
        </p>
      </div>
      <div>
        <h3>Recover interrupted work</h3>
        <p>
          <Link to="/docs/features/task-recovery">Task recovery</Link> saves completed tool results. When you reopen the project,
          the agent can resume interrupted work according to each tool’s recovery rules.
        </p>
      </div>
    </div>
  </section>
);
