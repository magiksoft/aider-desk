import { DefaultTaskState, TaskData } from '@common/types';
import { useTranslation } from 'react-i18next';
import { MouseEvent, useRef, useState, useLayoutEffect, memo } from 'react';
import { HiOutlinePencil, HiOutlineTrash } from 'react-icons/hi';
import { FaEllipsisVertical } from 'react-icons/fa6';
import { IoLogoMarkdown } from 'react-icons/io';
import { MdImage, MdPushPin, MdVerticalAlignTop } from 'react-icons/md';
import { BiDuplicate, BiArchive, BiArchiveIn, BiCopy } from 'react-icons/bi';
import { createPortal } from 'react-dom';
import { clsx } from 'clsx';

import { TaskGroupMenuItems } from './TaskGroupMenuItems';
import { TaskStateMenuItem } from './TaskStateMenuItem';
import { TaskSubmenu } from './TaskMenuSubmenu';
import { TaskGroupMenu } from './useTaskGroups';

import { useTaskStates } from '@/contexts/ExtensionsContext';
import { useClickOutside } from '@/hooks/useClickOutside';

type Props = {
  task: TaskData;
  onEdit: () => void;
  onDelete?: () => void;
  onCopyAsMarkdown?: () => void;
  onExportToMarkdown?: () => void;
  onExportToImage?: () => void;
  onDuplicateTask?: () => void;
  onArchiveTask?: () => void;
  onUnarchiveTask?: () => void;
  groupMenu?: TaskGroupMenu;
  onTogglePin?: () => void;
  onChangeState?: (newState: string) => void;
  onMoveToTop?: () => void;
  isPinned?: boolean;
};

export const TaskMenuButton = memo(
  ({
    task,
    onEdit,
    onDelete,
    onCopyAsMarkdown,
    onExportToMarkdown,
    onExportToImage,
    onDuplicateTask,
    onArchiveTask,
    onUnarchiveTask,
    groupMenu,
    onTogglePin,
    onChangeState,
    onMoveToTop,
    isPinned,
  }: Props) => {
    const { t } = useTranslation();
    const definitions = useTaskStates(task.baseDir);
    const isNewTask = !task.createdAt;
    const [isMenuOpen, setIsMenuOpen] = useState(false);
    const [active, setActive] = useState<TaskSubmenu | null>(null);
    const menuRef = useRef<HTMLDivElement>(null);
    const buttonRef = useRef<HTMLDivElement>(null);
    const submenuRef = useRef<HTMLDivElement>(null);
    const submenu = { active, onChange: setActive, submenuRef };

    useLayoutEffect(() => {
      if (!isMenuOpen) {
        return;
      }

      const updatePosition = () => {
        const rect = buttonRef.current?.getBoundingClientRect();
        const menu = menuRef.current;
        if (!rect || !menu) {
          return;
        }
        menu.style.top = `${Math.max(4, Math.min(rect.bottom + 4, window.innerHeight - menu.offsetHeight - 4))}px`;
        menu.style.left = `${Math.max(4, rect.right - 170)}px`;
      };

      updatePosition();
      window.addEventListener('scroll', updatePosition, true);
      window.addEventListener('resize', updatePosition);
      return () => {
        window.removeEventListener('scroll', updatePosition, true);
        window.removeEventListener('resize', updatePosition);
      };
    }, [isMenuOpen]);

    const closeMenu = () => {
      setIsMenuOpen(false);
      setActive(null);
    };

    useClickOutside([menuRef, buttonRef, submenuRef], closeMenu, isMenuOpen);

    const handleMenuClick = (event: MouseEvent) => {
      event.stopPropagation();
      setActive(null);
      setIsMenuOpen(!isMenuOpen);
    };

    const handleEditClick = (e: MouseEvent) => {
      e.stopPropagation();
      onEdit();
      setIsMenuOpen(false);
    };

    const handleDeleteClick = (e: MouseEvent) => {
      e.stopPropagation();
      onDelete?.();
      setIsMenuOpen(false);
    };

    const handleCopyAsMarkdownClick = (e: MouseEvent) => {
      e.stopPropagation();
      onCopyAsMarkdown?.();
      setIsMenuOpen(false);
    };

    const handleExportToMarkdownClick = (e: MouseEvent) => {
      e.stopPropagation();
      onExportToMarkdown?.();
      setIsMenuOpen(false);
    };

    const handleExportToImageClick = (e: MouseEvent) => {
      e.stopPropagation();
      onExportToImage?.();
      setIsMenuOpen(false);
    };

    const handleDuplicateTaskClick = (e: MouseEvent) => {
      e.stopPropagation();
      onDuplicateTask?.();
      setIsMenuOpen(false);
    };

    const handleArchiveTaskClick = (e: MouseEvent) => {
      e.stopPropagation();
      onArchiveTask?.();
      setIsMenuOpen(false);
    };

    const handleUnarchiveTaskClick = (e: MouseEvent) => {
      e.stopPropagation();
      onUnarchiveTask?.();
      setIsMenuOpen(false);
    };

    const handlePinClick = (e: MouseEvent) => {
      e.stopPropagation();
      onTogglePin?.();
    };

    const handleMoveToTopClick = (e: MouseEvent) => {
      e.stopPropagation();
      onMoveToTop?.();
      setIsMenuOpen(false);
    };

    const handleStateChange = (state: string) => {
      onChangeState?.(state);
      closeMenu();
    };

    return (
      <div className={clsx('relative flex items-center', isMenuOpen ? 'flex' : 'w-0 group-hover:w-auto')}>
        <div ref={buttonRef}>
          <button
            aria-label={t('splitButton.moreActions')}
            className={clsx(
              'transition-opacity p-1.5 rounded-md hover:bg-bg-tertiary text-text-muted hover:text-text-primary',
              !isMenuOpen && 'opacity-0 group-hover:opacity-100',
            )}
            onClick={handleMenuClick}
          >
            <FaEllipsisVertical className="w-4 h-4" />
          </button>
        </div>
        {isMenuOpen &&
          createPortal(
            <div
              ref={menuRef}
              className="fixed w-[170px] max-h-[calc(100vh-8px)] overflow-y-auto bg-bg-secondary-light border border-border-default-dark rounded shadow-lg z-[9999]"
            >
              <ul className="display-none group-hover:display-block">
                <li
                  className="flex items-center gap-2 px-2 py-1 text-2xs text-text-primary hover:bg-bg-tertiary cursor-pointer transition-colors"
                  onClick={handleEditClick}
                >
                  <HiOutlinePencil className="w-4 h-4" />
                  <span className="whitespace-nowrap">{t('taskSidebar.rename')}</span>
                </li>
                {onTogglePin && !isNewTask && (
                  <li
                    className="flex items-center gap-2 px-2 py-1 text-2xs text-text-primary hover:bg-bg-tertiary cursor-pointer transition-colors"
                    onClick={handlePinClick}
                  >
                    <MdPushPin className={clsx('w-4 h-4', isPinned && 'rotate-45')} />
                    <span className="whitespace-nowrap">{isPinned ? t('taskSidebar.unpinTask') : t('taskSidebar.pinTask')}</span>
                  </li>
                )}
                {groupMenu && <TaskGroupMenuItems {...submenu} menu={groupMenu} taskIds={[task.id]} onClose={closeMenu} />}
                {onCopyAsMarkdown && (
                  <li
                    className="flex items-center gap-2 px-2 py-1 text-2xs text-text-primary hover:bg-bg-tertiary cursor-pointer transition-colors"
                    onClick={handleCopyAsMarkdownClick}
                  >
                    <BiCopy className="w-4 h-4" />
                    <span className="whitespace-nowrap">{t('taskSidebar.copyAsMarkdown')}</span>
                  </li>
                )}
                {onExportToMarkdown && (
                  <li
                    className="flex items-center gap-2 px-2 py-1 text-2xs text-text-primary hover:bg-bg-tertiary cursor-pointer transition-colors"
                    onClick={handleExportToMarkdownClick}
                  >
                    <IoLogoMarkdown className="w-4 h-4" />
                    <span className="whitespace-nowrap">{t('taskSidebar.exportAsMarkdown')}</span>
                  </li>
                )}
                {onExportToImage && (
                  <li
                    className="flex items-center gap-2 px-2 py-1 text-2xs text-text-primary hover:bg-bg-tertiary cursor-pointer transition-colors"
                    onClick={handleExportToImageClick}
                  >
                    <MdImage className="w-4 h-4" />
                    <span className="whitespace-nowrap">{t('taskSidebar.exportAsImage')}</span>
                  </li>
                )}
                {onDuplicateTask && (
                  <li
                    className="flex items-center gap-2 px-2 py-1 text-2xs text-text-primary hover:bg-bg-tertiary cursor-pointer transition-colors"
                    onClick={handleDuplicateTaskClick}
                  >
                    <BiDuplicate className="w-4 h-4" />
                    <span className="whitespace-nowrap">{t('taskSidebar.duplicateTask')}</span>
                  </li>
                )}
                {task.state !== DefaultTaskState.InProgress && !isNewTask && (
                  <TaskStateMenuItem {...submenu} definitions={definitions} onStateChange={handleStateChange} />
                )}
                {onMoveToTop && !isNewTask && (
                  <li
                    className="flex items-center gap-2 px-2 py-1 text-2xs text-text-primary hover:bg-bg-tertiary cursor-pointer transition-colors"
                    onClick={handleMoveToTopClick}
                  >
                    <MdVerticalAlignTop className="w-4 h-4" />
                    <span className="whitespace-nowrap">{t('taskSidebar.moveToTop')}</span>
                  </li>
                )}
                {onArchiveTask && (
                  <li
                    className="flex items-center gap-2 px-2 py-1 text-2xs text-text-primary hover:bg-bg-tertiary cursor-pointer transition-colors"
                    onClick={handleArchiveTaskClick}
                  >
                    <BiArchive className="w-4 h-4" />
                    <span className="whitespace-nowrap">{t('taskSidebar.archiveTask')}</span>
                  </li>
                )}
                {onUnarchiveTask && (
                  <li
                    className="flex items-center gap-2 px-2 py-1 text-2xs text-text-primary hover:bg-bg-tertiary cursor-pointer transition-colors"
                    onClick={handleUnarchiveTaskClick}
                  >
                    <BiArchiveIn className="w-4 h-4" />
                    <span className="whitespace-nowrap">{t('taskSidebar.unarchiveTask')}</span>
                  </li>
                )}
                {onDelete && (
                  <li
                    className="flex items-center gap-2 px-2 py-1 text-2xs text-text-primary hover:bg-bg-tertiary cursor-pointer transition-colors"
                    onClick={handleDeleteClick}
                  >
                    <HiOutlineTrash className="w-4 h-4 text-error" />
                    <span className="whitespace-nowrap">{t('taskSidebar.deleteTask')}</span>
                  </li>
                )}
              </ul>
            </div>,
            document.body,
          )}
      </div>
    );
  },
);

TaskMenuButton.displayName = 'TaskMenuButton';
