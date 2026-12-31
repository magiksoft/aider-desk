import { MouseEvent, ReactNode, RefObject, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { MdChevronRight } from 'react-icons/md';
import { clsx } from 'clsx';

export enum TaskSubmenu {
  Group,
  State,
}

export type SubmenuProps = {
  active: TaskSubmenu | null;
  onChange: (submenu: TaskSubmenu | null) => void;
  submenuRef: RefObject<HTMLDivElement | null>;
};

type Props = SubmenuProps & {
  type: TaskSubmenu;
  icon: ReactNode;
  label: string;
  children: ReactNode;
};

export const TaskMenuSubmenu = ({ type, active, onChange, submenuRef, icon, label, children }: Props) => {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const open = active === type;
  const handleToggle = (event: MouseEvent) => {
    event.stopPropagation();
    onChange(open ? null : type);
  };
  const stopPropagation = (event: MouseEvent) => event.stopPropagation();

  useLayoutEffect(() => {
    if (!open) {
      return;
    }
    const updatePosition = () => {
      const rect = buttonRef.current?.getBoundingClientRect();
      const menu = submenuRef.current;
      if (!rect || !menu) {
        return;
      }
      const right = rect.right + 4;
      const left = right + menu.offsetWidth <= window.innerWidth - 4 ? right : rect.left - menu.offsetWidth - 4;
      menu.style.left = `${Math.max(4, left)}px`;
      menu.style.top = `${Math.max(4, Math.min(rect.top, window.innerHeight - menu.offsetHeight - 4))}px`;
    };
    updatePosition();
    window.addEventListener('scroll', updatePosition, true);
    window.addEventListener('resize', updatePosition);
    return () => {
      window.removeEventListener('scroll', updatePosition, true);
      window.removeEventListener('resize', updatePosition);
    };
  }, [open, submenuRef]);

  return (
    <li>
      <button
        ref={buttonRef}
        type="button"
        className="flex w-full items-center gap-2 px-2 py-1 text-left text-2xs text-text-primary hover:bg-bg-tertiary transition-colors"
        aria-expanded={open}
        onClick={handleToggle}
      >
        {icon}
        <span className="flex-1">{label}</span>
        <MdChevronRight className={clsx('size-3.5 text-text-muted', open && 'rotate-90')} />
      </button>
      {open &&
        createPortal(
          <div
            ref={submenuRef}
            role="group"
            aria-label={label}
            className="fixed z-[9999] max-h-[calc(100vh-8px)] w-[180px] overflow-y-auto rounded border border-border-default-dark bg-bg-secondary-light py-1 shadow-lg"
            onClick={stopPropagation}
          >
            {children}
          </div>,
          document.body,
        )}
    </li>
  );
};
