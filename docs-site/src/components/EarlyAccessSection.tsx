import { useState } from 'react';
import { ArrowRightIcon, LayersIcon, MonitorIcon } from './Icons';
import { Product, WaitlistDialog } from './WaitlistDialog';
import { captureLandingEvent } from '../lib/posthog';
import base from '../pages/index.module.css';
import styles from './EarlyAccessSection.module.css';

const products = [
  {
    name: Product.Teams,
    icon: LayersIcon,
    question: 'What if your next teammate could start with the workflow you just built?',
    description:
      'Share project decisions, agent profiles, skills and workflows. Give teammates the same starting point, with shared approval rules and a record of who approved what.',
  },
  {
    name: Product.Cloud,
    icon: MonitorIcon,
    question: 'What if you could review a task without going back to your desk?',
    description:
      'Check a plan from your phone and approve the next step. Pick up on another computer with your tasks, memories, agent profiles and settings in sync.',
  },
];

export const EarlyAccessSection = () => {
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const handleClose = () => setSelectedProduct(null);

  return (
    <section id="early-access" className={base.wrap} aria-labelledby="early-access-title">
      <div className={base.label}>Under consideration</div>
      <h2 id="early-access-title">What should we build next?</h2>
      <p>
        We’re considering two optional services. Neither is available yet.
        <br />
        Join one waitlist or both to help us decide what to build.
      </p>
      <div className={styles.grid}>
        {products.map(({ name, icon: Icon, question, description }) => {
          const handleJoin = () => {
            captureLandingEvent('landing-early-access-clicked', { product: name });
            setSelectedProduct(name);
          };
          return (
            <div key={name} className={styles.product}>
              <h3>
                <Icon size={24} /> AiderDesk {name}
              </h3>
              <strong>{question}</strong>
              <p>{description}</p>
              <button type="button" className={base.primary} onClick={handleJoin} aria-haspopup="dialog">
                Join the {name} waitlist <ArrowRightIcon size={16} />
              </button>
            </div>
          );
        })}
      </div>
      <div className={styles.note}>Desktop stays free for individual developers. You won’t need either service to use it.</div>
      {selectedProduct && <WaitlistDialog product={selectedProduct} onClose={handleClose} />}
    </section>
  );
};
