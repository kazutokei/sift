import { useEffect, useRef } from 'react';

export interface UseTriageShortcutsOptions {
  enabled?: boolean;
  onMoveToSlot: (slotIndex: number) => void;
  onKeep: () => void;
  onSkip: () => void;
  onStartRename: () => void;
  onTrash: () => void;
  onPrev: () => void;
  onNext: () => void;
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return false;
}

export function useTriageShortcuts(options: UseTriageShortcutsOptions): void {
  const { enabled = true } = options;
  const optionsRef = useRef(options);
  optionsRef.current = options;

  useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (isEditableTarget(event.target)) return;

      const key = event.key;
      if (event.repeat && key !== 'ArrowLeft' && key !== 'ArrowRight') return;
      if (document.querySelector('[role="dialog"]')) return;
      if (key >= '1' && key <= '9') {
        event.preventDefault();
        optionsRef.current.onMoveToSlot(Number(key) - 1);
        return;
      }

      const lower = key.toLowerCase();
      if (lower === 'k') {
        event.preventDefault();
        optionsRef.current.onKeep();
      } else if (lower === 's') {
        event.preventDefault();
        optionsRef.current.onSkip();
      } else if (lower === 'r') {
        event.preventDefault();
        optionsRef.current.onStartRename();
      } else if (key === 'Delete') {
        event.preventDefault();
        optionsRef.current.onTrash();
      } else if (key === 'ArrowLeft') {
        event.preventDefault();
        optionsRef.current.onPrev();
      } else if (key === 'ArrowRight') {
        event.preventDefault();
        optionsRef.current.onNext();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [enabled]);
}
