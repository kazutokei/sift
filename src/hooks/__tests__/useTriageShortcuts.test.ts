import '@testing-library/jest-dom/vitest';
import { fireEvent, render } from '@testing-library/react';
import { createElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { useTriageShortcuts } from '../useTriageShortcuts';

interface HarnessProps {
  onMoveToSlot: (slotIndex: number) => void;
  onKeep: () => void;
  onSkip: () => void;
  onStartRename: () => void;
  onTrash: () => void;
  onPrev: () => void;
  onNext: () => void;
}

function ShortcutHarness(props: HarnessProps) {
  useTriageShortcuts(props);
  return createElement(
    'div',
    null,
    createElement('input', { 'aria-label': 'Rename input', type: 'text' }),
    createElement('textarea', { 'aria-label': 'Notes textarea' }),
    createElement('div', { 'data-testid': 'outside', tabIndex: -1 }, 'Outside'),
  );
}

describe('useTriageShortcuts', () => {
  it('suppresses_shortcuts_when_input_is_focused', () => {
    const handlers = {
      onMoveToSlot: vi.fn(),
      onKeep: vi.fn(),
      onSkip: vi.fn(),
      onStartRename: vi.fn(),
      onTrash: vi.fn(),
      onPrev: vi.fn(),
      onNext: vi.fn(),
    };

    const { getByLabelText } = render(createElement(ShortcutHarness, handlers));
    const keys = ['1', 'k', 's', 'r', 'Delete', 'ArrowLeft', 'ArrowRight'];

    const input = getByLabelText('Rename input');
    input.focus();
    for (const key of keys) {
      fireEvent.keyDown(input, { key });
    }

    const textarea = getByLabelText('Notes textarea');
    textarea.focus();
    for (const key of keys) {
      fireEvent.keyDown(textarea, { key });
    }

    expect(handlers.onMoveToSlot).not.toHaveBeenCalled();
    expect(handlers.onKeep).not.toHaveBeenCalled();
    expect(handlers.onSkip).not.toHaveBeenCalled();
    expect(handlers.onStartRename).not.toHaveBeenCalled();
    expect(handlers.onTrash).not.toHaveBeenCalled();
    expect(handlers.onPrev).not.toHaveBeenCalled();
    expect(handlers.onNext).not.toHaveBeenCalled();
  });

  it('dispatches_hotkey_actions_when_unfocused', () => {
    const handlers = {
      onMoveToSlot: vi.fn(),
      onKeep: vi.fn(),
      onSkip: vi.fn(),
      onStartRename: vi.fn(),
      onTrash: vi.fn(),
      onPrev: vi.fn(),
      onNext: vi.fn(),
    };

    const { getByTestId } = render(createElement(ShortcutHarness, handlers));
    const target = getByTestId('outside');
    target.focus();

    fireEvent.keyDown(target, { key: 'Delete', repeat: true });
    fireEvent.keyDown(target, { key: '1', repeat: true });
    for (let slot = 1; slot <= 9; slot += 1) {
      fireEvent.keyDown(target, { key: String(slot) });
    }
    fireEvent.keyDown(target, { key: 'k' });
    fireEvent.keyDown(target, { key: 's' });
    fireEvent.keyDown(target, { key: 'r' });
    fireEvent.keyDown(target, { key: 'Delete' });
    fireEvent.keyDown(target, { key: 'ArrowLeft' });
    fireEvent.keyDown(target, { key: 'ArrowRight' });

    expect(handlers.onMoveToSlot).toHaveBeenCalledTimes(9);
    for (let idx = 0; idx < 9; idx += 1) {
      expect(handlers.onMoveToSlot).toHaveBeenNthCalledWith(idx + 1, idx);
    }
    expect(handlers.onKeep).toHaveBeenCalledTimes(1);
    expect(handlers.onSkip).toHaveBeenCalledTimes(1);
    expect(handlers.onStartRename).toHaveBeenCalledTimes(1);
    expect(handlers.onTrash).toHaveBeenCalledTimes(1);
    expect(handlers.onPrev).toHaveBeenCalledTimes(1);
    expect(handlers.onNext).toHaveBeenCalledTimes(1);
  });
});
