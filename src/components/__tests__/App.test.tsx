import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppConfig, DefaultFolders } from '../../types/sift';
import * as tauri from '../../lib/tauri';
import App from '../../App';

vi.mock('../../lib/tauri', () => ({
  getConfig: vi.fn(),
  updateConfig: vi.fn(),
  getDefaultFolders: vi.fn(),
  startScan: vi.fn(),
  cancelScan: vi.fn(),
  onScanProgress: vi.fn(),
  getTextPreview: vi.fn(),
  getZipPreview: vi.fn(),
  getDocumentPreview: vi.fn(),
  getEmbeddedImagePreview: vi.fn(),
  moveFiles: vi.fn(),
  renameFile: vi.fn(),
  trashFiles: vi.fn(),
  undoLast: vi.fn(),
  getUndoStatus: vi.fn(),
  openFile: vi.fn(),
  revealInExplorer: vi.fn(),
  openRecycleBin: vi.fn(),
  testFolderAccess: vi.fn(),
  pickFolderDialog: vi.fn(),
  toAssetUrl: vi.fn((p: string) => `asset://${p}`),
}));

const defaultConfig: AppConfig = {
  pinnedDestinations: [],
  recentFolders: [],
  largeFileThresholdBytes: 104_857_600,
  includeSubfolders: false,
  skipSystemJunk: true,
  staleDaysThreshold: 90,
  rules: [],
  onboardingCompleted: true,
};

const defaultFolders: DefaultFolders = {
  downloads: 'C:\\Users\\Test\\Downloads',
  desktop: null,
  documents: null,
};

describe('App scan recovery', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(tauri.getConfig).mockResolvedValue({ ...defaultConfig });
    vi.mocked(tauri.updateConfig).mockResolvedValue(undefined);
    vi.mocked(tauri.getDefaultFolders).mockResolvedValue({ ...defaultFolders });
    vi.mocked(tauri.getUndoStatus).mockResolvedValue({ count: 0, latestLabel: null });
    vi.mocked(tauri.onScanProgress).mockResolvedValue(() => {});
  });

  it('shows recovery screen on failed initial scan and retries when clicked', async () => {
    vi.mocked(tauri.startScan).mockRejectedValueOnce(new Error('Permission denied'));
    vi.mocked(tauri.startScan).mockResolvedValueOnce({
      rootPath: 'C:\\Users\\Test\\Downloads',
      files: [],
      bucketSummaries: [],
      largeCount: 0,
      largeBytes: 0,
      staleCount: 0,
      staleBytes: 0,
      emptyFolders: [],
      duplicates: [],
      duplicateReclaimableBytes: 0,
      skippedErrors: 0,
    });

    render(<App />);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Downloads' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Downloads' }));

    await waitFor(() => {
      expect(screen.getByText("Scan didn't finish")).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: 'Retry scan' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Choose folder' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Retry scan' }));
    await waitFor(() => {
      expect(tauri.startScan).toHaveBeenCalledTimes(2);
    });
  });
});
