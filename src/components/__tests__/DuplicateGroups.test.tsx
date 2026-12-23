import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { DuplicateGroup, ScanResult, ScannedFile } from '../../types/sift';
import { DuplicateGroups } from '../DuplicateGroups';
import { QuickSweep } from '../QuickSweep';

vi.mock('../../lib/tauri', () => ({
  toAssetUrl: (path: string) => `asset://localhost/${encodeURIComponent(path)}`,
  getTextPreview: vi.fn().mockResolvedValue({
    content: '',
    truncated: false,
    totalBytes: 0,
  }),
  getZipPreview: vi.fn().mockResolvedValue({
    entries: [],
    totalEntries: 0,
    truncated: false,
  }),
}));

function makeFile(
  path: string,
  name: string,
  modifiedMs: number,
  sizeBytes = 2048,
): ScannedFile {
  return {
    path,
    name,
    extension: name.split('.').pop() ?? '',
    sizeBytes,
    modifiedMs,
    createdMs: modifiedMs,
    category: 'documents',
    isLarge: false,
    isStale: false,
  };
}

describe('DuplicateGroups', () => {
  const oldest = makeFile('C:\\Downloads\\old.pdf', 'old.pdf', 1_700_000_000_000);
  const middle = makeFile('C:\\Downloads\\mid.pdf', 'mid.pdf', 1_700_000_100_000);
  const newest = makeFile('C:\\Downloads\\new.pdf', 'new.pdf', 1_700_000_200_000);

  const group: DuplicateGroup = {
    hash: 'abc123def456',
    sizeBytes: 2048,
    files: [oldest, middle, newest],
    reclaimableBytes: 4096,
  };

  function Harness() {
    const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
    const toggle = (path: string) => {
      setSelectedPaths((prev) => {
        const next = new Set(prev);
        if (next.has(path)) next.delete(path);
        else next.add(path);
        return next;
      });
    };
    return (
      <DuplicateGroups
        groups={[group]}
        selectedPaths={selectedPaths}
        onToggleSelect={toggle}
        onSelectPaths={(paths) => setSelectedPaths(new Set(paths))}
        onOpenFile={vi.fn()}
        onRevealFile={vi.fn()}
      />
    );
  }

  it('select_all_except_newest_keeps_newest_unchecked', () => {
    render(<Harness />);

    fireEvent.click(screen.getByRole('button', { name: /select all except newest/i }));

    expect(screen.getByLabelText('Select old.pdf')).toBeChecked();
    expect(screen.getByLabelText('Select mid.pdf')).toBeChecked();
    expect(screen.getByLabelText('Select new.pdf')).not.toBeChecked();
  });

  it('select_all_except_oldest_keeps_oldest_unchecked', () => {
    render(<Harness />);

    fireEvent.click(screen.getByRole('button', { name: /select all except oldest/i }));

    expect(screen.getByLabelText('Select old.pdf')).not.toBeChecked();
    expect(screen.getByLabelText('Select mid.pdf')).toBeChecked();
    expect(screen.getByLabelText('Select new.pdf')).toBeChecked();
  });
});

describe('QuickSweep multi-select', () => {
  it('shift_click_selects_range_in_quick_sweep', async () => {
    const widthDesc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
    const heightDesc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight');
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 1024 });
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, value: 800 });

    try {
      const files = [
        makeFile('C:\\Downloads\\a.txt', 'a.txt', 1_700_000_400_000),
        makeFile('C:\\Downloads\\b.txt', 'b.txt', 1_700_000_300_000),
        makeFile('C:\\Downloads\\c.txt', 'c.txt', 1_700_000_200_000),
        makeFile('C:\\Downloads\\d.txt', 'd.txt', 1_700_000_100_000),
      ];

      const scanResult: ScanResult = {
        rootPath: 'C:\\Downloads',
        files,
        bucketSummaries: [
          { category: 'installers', count: 0, totalBytes: 0 },
          { category: 'archives', count: 0, totalBytes: 0 },
          { category: 'mediaAssets', count: 0, totalBytes: 0 },
          { category: 'documents', count: 4, totalBytes: 8192 },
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

      // Click first row (a.txt) to set anchor, then Shift+Click third row (c.txt)
      const rows = within(screen.getByRole('listbox', { name: 'Files' })).getAllByRole('option');
      fireEvent.click(rows[0]);
      fireEvent.click(rows[2], { shiftKey: true });

      expect(await screen.findByText('3 selected')).toBeInTheDocument();
    } finally {
      if (widthDesc) Object.defineProperty(HTMLElement.prototype, 'clientWidth', widthDesc);
      if (heightDesc) Object.defineProperty(HTMLElement.prototype, 'clientHeight', heightDesc);
    }
  });
});
