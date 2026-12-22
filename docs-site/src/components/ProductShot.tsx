import { useRef } from 'react';
import styles from './ProductShot.module.css';

type Props = {
  src: string;
  alt: string;
  caption: string;
};

export const ProductShot = ({ src, alt, caption }: Props) => {
  const dialog = useRef<HTMLDialogElement>(null);
  const open = () => dialog.current?.showModal();
  const close = () => dialog.current?.close();
  return (
    <figure className={styles.shot}>
      <button type="button" className={styles.enlarge} onClick={open} aria-haspopup="dialog" aria-label={`Enlarge: ${caption}`}>
        <img src={src} alt={alt} loading="lazy" />
        <span aria-hidden="true">↗</span>
      </button>
      <figcaption>{caption}</figcaption>
      <dialog ref={dialog} className={styles.dialog} aria-label={caption}>
        <button type="button" onClick={close}>
          Close ×
        </button>
        <div>
          <img src={src} alt={alt} loading="lazy" />
        </div>
      </dialog>
    </figure>
  );
};
