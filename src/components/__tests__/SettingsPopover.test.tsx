import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../../types/sift';
import { SettingsPopover } from '../SettingsPopover';

const baseConfig: AppConfig = {
  pinnedDestinations: [],
  recentFolders: [],
  largeFileThresholdBytes: 100 * 1024 * 1024,
  includeSubfolders: false,
  skipSystemJunk: true,
  staleDaysThreshold: 90,
  rules: [],
  onboardingCompleted: true,
};

describe('SettingsPopover', () => {
  it('commits typed threshold when clicking outside and clamps values above max', () => {
    const onUpdate = vi.fn();
    render(
      <div>
        <SettingsPopover
          config={baseConfig}
          onUpdateSettings={onUpdate}
          onClearRecent={vi.fn()}
          onOpenSetup={vi.fn()}
        />
        <button type="button">Outside</button>
      </div>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    const thresholdInput = screen.getByLabelText('Large file threshold (MB)') as HTMLInputElement;
    fireEvent.change(thresholdInput, { target: { value: '999999' } });
    fireEvent.mouseDown(screen.getByRole('button', { name: 'Outside' }));

    expect(onUpdate).toHaveBeenCalledWith({
      largeFileThresholdBytes: 100_000 * 1024 * 1024,
    });

    // Reopen popover and verify input displays clamped value.
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    const reopened = screen.getByLabelText('Large file threshold (MB)') as HTMLInputElement;
    expect(reopened.value).toBe('100000');
  });
});
