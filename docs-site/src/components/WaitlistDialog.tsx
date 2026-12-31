import { type FormEvent, useEffect, useRef, useState } from 'react';
import { captureLandingEvent } from '../lib/posthog';
import styles from './EarlyAccessSection.module.css';

const WAITLIST_URL = 'https://aiderdesk-waitlist.fra.appwrite.run';

export enum Product {
  Teams = 'Teams',
  Cloud = 'Cloud',
}

type Props = {
  product: Product;
  onClose: () => void;
};

export const WaitlistDialog = ({ product, onClose }: Props) => {
  const dialog = useRef<HTMLDialogElement>(null);
  const [submitting, setSubmitting] = useState(false);
  const [joined, setJoined] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  const handleClose = () => dialog.current?.close();

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    const form = new FormData(event.currentTarget);
    const selectedProduct = String(form.get('product'));
    setSubmitting(true);
    setError('');
    try {
      const response = await fetch(WAITLIST_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: form.get('email'), product: form.get('product'), website: form.get('website') }),
        signal: AbortSignal.timeout(15000),
      });
      if (response.status === 400) {
        setError('Check your email address and try again.');
        captureLandingEvent('landing-waitlist-failed', { product: selectedProduct, reason: 'invalid-email' });
      } else if (response.status === 429) {
        setError('Too many requests. Please try again in a minute.');
        captureLandingEvent('landing-waitlist-failed', { product: selectedProduct, reason: 'rate-limited' });
      } else if (response.ok && (await response.json()).ok === true) {
        setJoined(true);
        captureLandingEvent('landing-waitlist-submitted', { product: selectedProduct });
      } else {
        setError('Could not join the waitlist. Please try again.');
        captureLandingEvent('landing-waitlist-failed', { product: selectedProduct, reason: 'server-error' });
      }
    } catch {
      setError('Could not reach the waitlist. Check your connection and try again.');
      captureLandingEvent('landing-waitlist-failed', { product: selectedProduct, reason: 'network-error' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <dialog ref={dialog} onClose={onClose} className={styles.dialog} aria-labelledby="waitlist-title">
      <h2 id="waitlist-title">Help us decide what to build</h2>
      {joined ? (
        <p role="status">Thanks for letting us know. If we open early access for your selection, we’ll email you.</p>
      ) : (
        <form onSubmit={handleSubmit}>
          <label>
            Email address
            <input
              type="email"
              name="email"
              autoComplete="email"
              placeholder="you@example.com"
              maxLength={254}
              disabled={submitting}
              required
            />
          </label>
          <input type="text" name="website" hidden tabIndex={-1} autoComplete="off" />
          <label>
            I’m interested in
            <select name="product" defaultValue={product.toLowerCase()} disabled={submitting}>
              <option value="teams">AiderDesk Teams</option>
              <option value="cloud">AiderDesk Cloud</option>
              <option value="both">Both Teams and Cloud</option>
            </select>
          </label>
          <p>
            By joining, you agree that Magiksoft may store your email and selection in the EU to measure interest and contact you
            about early access only.
          </p>
          {error && (
            <p role="alert" className={styles.error}>
              {error}
            </p>
          )}
          <button className={styles.primary} type="submit" disabled={submitting}>
            {submitting ? 'Joining…' : 'Join waitlist'}
          </button>
        </form>
      )}
      <button type="button" className={styles.close} onClick={handleClose}>
        {joined ? 'Done' : 'Cancel'}
      </button>
    </dialog>
  );
};
