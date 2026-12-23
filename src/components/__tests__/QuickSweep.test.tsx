import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScanResult, ScannedFile } from '../../types/sift';
import { QuickSweep } from '../QuickSweep';

vi.mock('../../lib/tauri', () => ({
  toAssetUrl: (path: string) => `asset://localhost/${encodeURIComponent(path)}`,
  getTextPreview: vi.fn().mockResolvedValue({
    content: 'hello world',
    truncated: false,
    totalBytes: 11,
  }),
  getZipPreview: vi.fn().mockResolvedValue({
    entries: [],
    totalEntries: 0,
    truncated: false,
  }),
}));

function makeFile(overrides: Partial<ScannedFile> & { path: string; name: string }): ScannedFile {
  return {
    extension: 'png',
    sizeBytes: 1024,
    modifiedMs: 1_700_000_000_000,
    createdMs: 1_700_000_000_000,
    category: 'mediaAssets',
    isLarge: false,
    isStale: false,
    ...overrides,
  };
}

describe('QuickSweep live preview', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('clicking_and_hovering_row_updates_live_preview_pane', () => {
    const widthDesc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
    const heightDesc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight');
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 1024 });
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, value: 800 });

    try {
      const first = makeFile({
        path: 'D:\\Downloads\\alpha.png',
        name: 'alpha.png',
        modifiedMs: 1_700_000_002_000,
      });
      const second = makeFile({
        path: 'D:\\Downloads\\beta.png',
        name: 'beta.png',
        modifiedMs: 1_700_000_001_000,
      });

      const scanResult: ScanResult = {
        rootPath: 'D:\\Downloads',
        files: [first, second],
        bucketSummaries: [
          { category: 'installers', count: 0, totalBytes: 0 },
          { category: 'archives', count: 0, totalBytes: 0 },
          { category: 'mediaAssets', count: 2, totalBytes: 2048 },
          { category: 'documents', count: 0, totalBytes: 0 },
          { category: 'other', count: 0, totalBytes: 0 },
        ],
        largeCount: 0,
        largeBytes: 0,
        staleCount: 0,
        staleBytes: 0,
        emptyFolders: [],
        duplicates: [],
        duplicateReclaimableBytes: 0,
        skippedErrors: 0,
      };

      render(
        <QuickSweep
          scanResult={scanResult}
          activeBucket="all"
          onBucketChange={vi.fn()}
          keptPaths={new Set()}
          isScanning={false}
          scanProgress={null}
          onCancelScan={vi.fn()}
          onMoveSelected={vi.fn()}
          onTrashSelected={vi.fn()}
          onTriageSelected={vi.fn()}
          onOpenFile={vi.fn()}
          onRevealFile={vi.fn()}
          pinnedDestinations={[]}
          onPickMoveDestination={vi.fn()}
        />,
      );

      const previewPane = screen.getByLabelText('Quick preview');
      expect(within(previewPane).getByText('alpha.png')).toBeInTheDocument();

      const rows = within(screen.getByRole('listbox', { name: 'Files' })).getAllByRole('option');
      fireEvent.click(rows[1]);
      expect(within(previewPane).getByText('beta.png')).toBeInTheDocument();

      fireEvent.mouseEnter(rows[0]);
      act(() => {
        vi.advanceTimersByTime(100);
      });
      expect(within(previewPane).getByText('alpha.png')).toBeInTheDocument();
    } finally {
      if (widthDesc) Object.defineProperty(HTMLElement.prototype, 'clientWidth', widthDesc);
      if (heightDesc) Object.defineProperty(HTMLElement.prototype, 'clientHeight', heightDesc);
    }
  });
});
