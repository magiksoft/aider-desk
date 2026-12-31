import { forwardRef, useImperativeHandle, useRef, UIEventHandler } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Message } from '@common/types';

import { VirtualizedMessages } from '../VirtualizedMessages';

const { settings, getListState } = vi.hoisted(() => ({
  settings: { showMessageMap: true, messageViewMode: 'normal' },
  getListState: vi.fn(() => ({ start: 0, end: 9 })),
}));

vi.mock('@/stores/settingsStore', () => ({
  useSettingsStore: (selector: (state: { settings: typeof settings }) => unknown) => selector({ settings }),
}));

vi.mock('../MessageBlockWrapper', () => ({
  MessageBlockWrapper: ({ message }: { message: Message }) => <div data-message-index={message.id} />,
}));

vi.mock('../MessageMap', () => ({
  MessageMap: ({ visibleIndex }: { visibleIndex: number }) => <div data-testid="visible-index">{visibleIndex}</div>,
}));

vi.mock('@/hooks/useUserMessageNavigation', () => ({
  useUserMessageNavigation: () => ({
    hasPreviousUserMessage: false,
    hasNextUserMessage: false,
  }),
}));

vi.mock('@/hooks/useScrollingPaused', () => ({
  useScrollingPaused: () => ({ scrollingPaused: true, eventHandlers: {} }),
}));

vi.mock('@legendapp/list/react', () => ({
  LegendList: forwardRef(function LegendList({ onScroll }: { onScroll: UIEventHandler<HTMLDivElement> }, ref) {
    const containerRef = useRef<HTMLDivElement>(null);
    useImperativeHandle(ref, () => ({ getScrollableNode: () => containerRef.current, getState: getListState }), []);
    return <div ref={containerRef} onScroll={onScroll} data-testid="legend-list" />;
  }),
}));

const messages: Message[] = Array.from({ length: 1024 }, (_, index) => ({ id: String(index), type: 'user', content: 'Question' }));

const advanceFrame = () => act(() => vi.advanceTimersByTime(20));

describe('VirtualizedMessages map visibility tracking', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    settings.showMessageMap = true;
    getListState.mockReset();
    getListState.mockReturnValue({ start: 0, end: 9 });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('does not read the virtualized visible range for a disabled map', () => {
    settings.showMessageMap = false;
    render(<VirtualizedMessages baseDir="/project" taskId="task" inProgress messages={messages} renderMarkdown />);

    fireEvent.scroll(screen.getByTestId('legend-list'));

    expect(getListState).not.toHaveBeenCalled();
    expect(screen.queryByTestId('visible-index')).not.toBeInTheDocument();
  });

  it('refreshes the virtualized visible range when the map is enabled again', () => {
    settings.showMessageMap = false;
    const { rerender } = render(<VirtualizedMessages baseDir="/project" taskId="task" inProgress messages={messages} renderMarkdown />);
    getListState.mockReturnValue({ start: 50, end: 60 });
    settings.showMessageMap = true;

    rerender(<VirtualizedMessages baseDir="/project" taskId="task" inProgress messages={[...messages]} renderMarkdown />);
    advanceFrame();

    expect(screen.getByTestId('visible-index')).toHaveTextContent(/^60$/);
    getListState.mockReturnValue({ start: 70, end: 80 });
    fireEvent.scroll(screen.getByTestId('legend-list'));
    expect(screen.getByTestId('visible-index')).toHaveTextContent(/^80$/);
  });
});
