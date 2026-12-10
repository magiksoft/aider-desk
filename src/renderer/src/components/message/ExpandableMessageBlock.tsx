import { ReactNode, useCallback, useEffect, useState, forwardRef, useImperativeHandle } from 'react';
import { useTranslation } from 'react-i18next';
import { isToolMessage, Message, UsageReportData } from '@common/types';
import { CgSpinner } from 'react-icons/cg';

import { MessageBar } from './MessageBar';

import { Accordion } from '@/components/common/Accordion';
import { useOptionalApi } from '@/contexts/ApiContext';
import { setMessages } from '@/stores/taskStore';

export interface ExpandableMessageBlockRef {
  open: () => void;
  close: () => void;
}

type Props = {
  title: ReactNode;
  message: Message;
  content: ReactNode;
  copyContent?: string;
  usageReport?: UsageReportData;
  onRemove?: () => void;
  initialExpanded?: boolean;
  onOpenChange?: (open: boolean) => void;
  onFork?: () => void;
  onRemoveUpTo?: () => void;
  hideMessageBar?: boolean;
};

export const ExpandableMessageBlock = forwardRef<ExpandableMessageBlockRef, Props>(
  (
    { title, message, content, copyContent, usageReport, onRemove, initialExpanded = false, onOpenChange, onFork, onRemoveUpTo, hideMessageBar = false },
    ref,
  ) => {
    const { t } = useTranslation();
    const api = useOptionalApi();
    const [isExpanded, setIsExpanded] = useState(initialExpanded);
    const [isInitialAutoExpand, setIsInitialAutoExpand] = useState(!initialExpanded);
    const [loadingDeferredOutput, setLoadingDeferredOutput] = useState(false);

    const isDeferredTool = isToolMessage(message) && message.responseDeferred === true;

    const loadDeferredOutputIfNeeded = useCallback(async () => {
      if (!isToolMessage(message) || !message.responseDeferred || !message.baseDir || !message.taskId || !api?.loadToolOutput || loadingDeferredOutput) {
        return;
      }
      setLoadingDeferredOutput(true);
      try {
        const fullResponse = await api.loadToolOutput(message.baseDir, message.taskId, message.id);
        if (fullResponse !== null) {
          setMessages(message.taskId, (prevMessages) =>
            prevMessages.map((item) => (item.id === message.id && isToolMessage(item) ? { ...item, content: fullResponse, responseDeferred: false } : item)),
          );
        }
      } catch (error) {
        // eslint-disable-next-line no-console
        console.error('Failed to load deferred tool output:', error);
      } finally {
        setLoadingDeferredOutput(false);
      }
    }, [api, loadingDeferredOutput, message]);

    const handleExpandedChange = (open: boolean) => {
      setIsExpanded(open);
      setIsInitialAutoExpand(false);
      if (open && isDeferredTool) {
        void loadDeferredOutputIfNeeded();
      }
      onOpenChange?.(open);
    };

    useImperativeHandle(ref, () => ({
      open: () => {
        handleExpandedChange(true);
      },
      close: () => {
        handleExpandedChange(false);
      },
    }));

    useEffect(() => {
      if (initialExpanded && isDeferredTool) {
        void loadDeferredOutputIfNeeded();
      }
    }, [initialExpanded, isDeferredTool, loadDeferredOutputIfNeeded]);

    useEffect(() => {
      let timeout: NodeJS.Timeout | null = null;

      if (isInitialAutoExpand && !isExpanded) {
        timeout = setTimeout(() => {
          if (isInitialAutoExpand) {
            setIsInitialAutoExpand(false);
          }
        }, 2000);
      }

      return () => {
        if (timeout) {
          clearTimeout(timeout);
        }
      };
    }, [isInitialAutoExpand, isExpanded]);

    return (
      <div data-message-block data-message-role="tool" className="border border-border-dark-light rounded-md group bg-bg-secondary">
        <Accordion
          title={title}
          isOpen={isExpanded}
          onOpenChange={handleExpandedChange}
          chevronPosition="right"
          scrollToVisibleWhenExpanded={!initialExpanded}
          showCollapseButton={!initialExpanded}
          noMaxHeight={true}
          buttonClassName="p-3 rounded-b-none"
        >
          <div className="relative">
            {isDeferredTool || loadingDeferredOutput ? (
              <div className="flex items-center justify-center gap-2 p-4 text-xs text-text-muted">
                <CgSpinner className="animate-spin w-4 h-4" />
                <span>{t('toolMessage.loadingOutput', { defaultValue: 'Loading output...' })}</span>
              </div>
            ) : (
              content
            )}
            {/* Gradient overlay for initial auto-expand */}
            {isInitialAutoExpand && (
              <div className="absolute bottom-0 left-0 right-0 h-8 bg-gradient-to-t from-bg-secondary via-bg-secondary to-transparent pointer-events-none"></div>
            )}
          </div>
        </Accordion>
        {!hideMessageBar && (
          <div data-message-chrome className="px-3 pb-3 bg-bg-secondary">
            <MessageBar
              className="mt-0"
              message={message}
              content={copyContent}
              usageReport={usageReport}
              remove={onRemove}
              onFork={onFork}
              onRemoveUpTo={onRemoveUpTo}
            />
          </div>
        )}
      </div>
    );
  },
);

ExpandableMessageBlock.displayName = 'ExpandableMessageBlock';
