import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  AppConfig,
  DefaultFolders,
  FileOpResult,
  ScanResult,
  ScannedFile,
  TrashResult,
  UndoOutcome,
} from '../../types/sift';
import * as tauri from '../../lib/tauri';
import { useSiftStore } from '../useSiftStore';

vi.mock('../../lib/tauri', () => ({
  getConfig: vi.fn(),
  updateConfig: vi.fn(),
  getDefaultFolders: vi.fn(),
  startScan: vi.fn(),
  cancelScan: vi.fn(),
  onScanProgress: vi.fn(),
  getTextPreview: vi.fn(),
  getZipPreview: vi.fn(),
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
  desktop: 'C:\\Users\\Test\\Desktop',
  documents: 'C:\\Users\\Test\\Documents',
};

function makeFile(overrides: Partial<ScannedFile> & { path: string; name: string }): ScannedFile {
  return {
    extension: 'txt',
    sizeBytes: 1024,
    modifiedMs: 1_700_000_000_000,
    createdMs: 1_700_000_000_000,
    category: 'documents',
    isLarge: false,
    isStale: false,
    ...overrides,
  };
}

function makeScanResult(rootPath: string, files: ScannedFile[]): ScanResult {
  return {
    rootPath,
    files,
    bucketSummaries: [],
    largeCount: files.filter((f) => f.isLarge).length,
    largeBytes: files.filter((f) => f.isLarge).reduce((s, f) => s + f.sizeBytes, 0),
    staleCount: files.filter((f) => f.isStale).length,
    staleBytes: files.filter((f) => f.isStale).reduce((s, f) => s + f.sizeBytes, 0),
    emptyFolders: [],
    duplicates: [],
    duplicateReclaimableBytes: 0,
    skippedErrors: 0,
  };
}

describe('useSiftStore', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(tauri.getConfig).mockResolvedValue({ ...defaultConfig });
    vi.mocked(tauri.updateConfig).mockResolvedValue(undefined);
    vi.mocked(tauri.getDefaultFolders).mockResolvedValue({ ...defaultFolders });
    vi.mocked(tauri.getUndoStatus).mockResolvedValue({ count: 0, latestLabel: null });
    vi.mocked(tauri.onScanProgress).mockResolvedValue(() => {});
    vi.mocked(tauri.cancelScan).mockResolvedValue(undefined);
  });

  it('clears saved recents without a rescan and keeps dismissed activity', async () => {
    vi.mocked(tauri.getConfig).mockResolvedValue({ ...defaultConfig, recentFolders: ['D:/Demo'] });
    const { result } = renderHook(() => useSiftStore());
    await waitFor(() => expect(result.current.configLoaded).toBe(true));
    await act(() => result.current.clearRecentFolders());
    expect(tauri.updateConfig).toHaveBeenCalledWith(defaultConfig);
    expect(tauri.startScan).not.toHaveBeenCalled();
    vi.mocked(tauri.trashFiles).mockResolvedValue({ trashed: ['D:/Demo/a'], reclaimedBytes: 0, failed: [] });
    await act(async () => { await result.current.trashEmptyFolders(['D:/Demo/a']); });
    expect(tauri.trashFiles).toHaveBeenCalledWith(['D:/Demo/a'], true);
    const notice = result.current.toasts[0];
    act(() => result.current.dismissToast(notice.id));
    expect(result.current.toasts).toHaveLength(0);
    expect(result.current.activity).toEqual([notice]);
  });

  it('auto-dismisses success toasts quickly while keeping them in activity', async () => {
    const { result } = renderHook(() => useSiftStore());
    await waitFor(() => expect(result.current.configLoaded).toBe(true));

    vi.useFakeTimers();
    try {
      vi.mocked(tauri.trashFiles).mockResolvedValue({
        trashed: ['D:/Demo/a.png'],
        reclaimedBytes: 100,
        failed: [],
      });
      await act(async () => {
        await result.current.trashFiles(['D:/Demo/a.png']);
      });

      expect(result.current.toasts).toHaveLength(1);
      const notice = result.current.toasts[0];

      act(() => {
        vi.advanceTimersByTime(2199);
      });
      expect(result.current.toasts).toHaveLength(1);

      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(result.current.toasts).toHaveLength(0);
      expect(result.current.activity).toEqual([notice]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keep_marks_are_scoped_per_folder_while_reclaimed_is_global', async () => {
    const folderA = 'C:\\FolderA';
    const folderB = 'C:\\FolderB';
    const fileA1 = makeFile({ path: 'C:\\FolderA\\keep-me.txt', name: 'keep-me.txt', sizeBytes: 500 });
    const fileA2 = makeFile({ path: 'C:\\FolderA\\trash-a.txt', name: 'trash-a.txt', sizeBytes: 2000 });
    const fileB1 = makeFile({ path: 'C:\\FolderB\\trash-b.txt', name: 'trash-b.txt', sizeBytes: 3000 });

    vi.mocked(tauri.startScan).mockImplementation(async (folderPath) => {
      if (folderPath === folderA) {
        return makeScanResult(folderA, [fileA1, fileA2]);
      }
      return makeScanResult(folderB, [fileB1]);
    });

    vi.mocked(tauri.trashFiles).mockImplementation(async (sources): Promise<TrashResult> => {
      if (sources.includes(fileA2.path)) {
        return { trashed: [fileA2.path], reclaimedBytes: 2000, failed: [] };
      }
      return { trashed: [fileB1.path], reclaimedBytes: 3000, failed: [] };
    });

    const { result } = renderHook(() => useSiftStore());
    await waitFor(() => expect(tauri.getConfig).toHaveBeenCalled());

    await act(async () => {
      await result.current.openFolder(folderA);
    });

    act(() => {
      result.current.keepFiles([fileA1.path]);
    });

    expect(result.current.keptPaths.has(fileA1.path)).toBe(true);
    expect(result.current.remainingCount).toBe(1);

    await act(async () => {
      await result.current.trashFiles([fileA2.path]);
    });
    expect(result.current.reclaimedBytes).toBe(2000);

    await act(async () => {
      await result.current.openFolder(folderB);
    });

    expect(result.current.keptPaths.has(fileA1.path)).toBe(false);
    expect(result.current.reclaimedBytes).toBe(2000);

    await act(async () => {
      await result.current.trashFiles([fileB1.path]);
    });
    expect(result.current.reclaimedBytes).toBe(5000);

    await act(async () => {
      await result.current.openFolder(folderA);
    });

    expect(result.current.keptPaths.has(fileA1.path)).toBe(true);
    expect(result.current.reclaimedBytes).toBe(5000);
  });

  it('prunes_stale_file_when_backend_reports_not_found', async () => {
    const folder = 'C:\\Downloads';
    const staleFile = makeFile({ path: 'C:\\Downloads\\gone.txt', name: 'gone.txt' });
    const otherFile = makeFile({ path: 'C:\\Downloads\\stay.txt', name: 'stay.txt' });

    vi.mocked(tauri.startScan).mockResolvedValue(makeScanResult(folder, [staleFile, otherFile]));
    vi.mocked(tauri.moveFiles).mockResolvedValue({
      succeeded: [],
      skippedSameFolder: [],
      failed: [{ path: staleFile.path, message: 'File not found', notFound: true }],
      undoStatus: { count: 0, latestLabel: null },
    } satisfies FileOpResult);

    const { result } = renderHook(() => useSiftStore());
    await waitFor(() => expect(tauri.getConfig).toHaveBeenCalled());

    await act(async () => {
      await result.current.openFolder(folder);
    });
    expect(result.current.scanResult?.files).toHaveLength(2);

    await act(async () => {
      await result.current.moveFiles([staleFile.path], 'C:\\Archive');
    });

    expect(result.current.scanResult?.files.map((f) => f.path)).toEqual([otherFile.path]);
    expect(result.current.undoStatus).toEqual({ count: 0, latestLabel: null });
    expect(result.current.toasts.some((t) => t.variant === 'error')).toBe(true);
  });

  it('undo_restores_file_into_active_view_when_same_root', async () => {
    const folder = 'C:\\Downloads';
    const file1 = makeFile({ path: 'C:\\Downloads\\a.txt', name: 'a.txt' });

    vi.mocked(tauri.startScan)
      .mockResolvedValueOnce(makeScanResult(folder, []))
      .mockResolvedValueOnce(makeScanResult(folder, [file1]));

    vi.mocked(tauri.undoLast).mockResolvedValue({
      kind: 'move',
      restored: [
        {
          originalPath: 'C:\\Archive\\a.txt',
          currentPath: 'C:\\Downloads\\a.txt',
          rootFolder: folder,
        },
      ],
      failed: [],
      undoStatus: { count: 0, latestLabel: null },
    } satisfies UndoOutcome);

    const { result } = renderHook(() => useSiftStore());
    await waitFor(() => expect(tauri.getConfig).toHaveBeenCalled());

    await act(async () => {
      await result.current.openFolder(folder);
    });
    expect(result.current.scanResult?.files).toHaveLength(0);

    await act(async () => {
      await result.current.undoLast();
    });

    expect(tauri.startScan).toHaveBeenCalledTimes(2);
    expect(result.current.scanResult?.files.map((f) => f.path)).toEqual([file1.path]);
    expect(result.current.undoStatus).toEqual({ count: 0, latestLabel: null });
  });

  it('clears_scan_result_when_switching_folders_and_on_failed_scan', async () => {
    const folderA = 'C:\\FolderA';
    const folderB = 'C:\\FolderB';
    const fileA = makeFile({ path: 'C:\\FolderA\\a.txt', name: 'a.txt' });

    let rejectFolderB: ((reason?: unknown) => void) | null = null;
    vi.mocked(tauri.startScan).mockImplementation((folderPath) => {
      if (folderPath === folderA) {
        return Promise.resolve(makeScanResult(folderA, [fileA]));
      }
      return new Promise<ScanResult>((_, reject) => {
        rejectFolderB = reject;
      });
    });

    const { result } = renderHook(() => useSiftStore());
    await waitFor(() => expect(tauri.getConfig).toHaveBeenCalled());

    await act(async () => {
      await result.current.openFolder(folderA);
    });
    expect(result.current.scanResult?.rootPath).toBe(folderA);
    expect(result.current.scanResult?.files).toHaveLength(1);

    let pendingOpen: Promise<void>;
    act(() => {
      pendingOpen = result.current.openFolder(folderB);
    });

    expect(result.current.scanResult).toBeNull();

    await act(async () => {
      rejectFolderB?.(new Error('Permission denied'));
      await pendingOpen!;
    });

    expect(result.current.scanResult).toBeNull();
    expect(result.current.isScanning).toBe(false);
    expect(result.current.toasts.some((t) => t.variant === 'error')).toBe(true);
  });

  it('goBack_restores_previous_bucket_view_and_folder', async () => {
    const folderA = 'C:\\FolderA';
    const folderB = 'C:\\FolderB';
    const fileA = makeFile({ path: 'C:\\FolderA\\a.png', name: 'a.png', extension: 'png' });
    const fileB = makeFile({ path: 'C:\\FolderB\\b.png', name: 'b.png', extension: 'png' });

    vi.mocked(tauri.startScan).mockImplementation((folderPath) =>
      Promise.resolve(
        folderPath === folderA
          ? makeScanResult(folderA, [fileA])
          : makeScanResult(folderB, [fileB]),
      ),
    );

    const { result } = renderHook(() => useSiftStore());
    await waitFor(() => expect(tauri.getConfig).toHaveBeenCalled());

    await act(async () => {
      await result.current.openFolder(folderA);
    });
    expect(result.current.canGoBack).toBe(false);

    act(() => {
      result.current.setActiveBucket('mediaAssets');
    });
    expect(result.current.canGoBack).toBe(true);

    act(() => {
      result.current.setViewMode('rapidTriage');
    });

    await act(async () => {
      await result.current.openFolder(folderB);
    });
    expect(result.current.activeFolder).toBe(folderB);

    await act(async () => {
      await result.current.goBack();
    });
    expect(result.current.activeFolder).toBe(folderA);
    expect(result.current.viewMode).toBe('rapidTriage');
    expect(result.current.activeBucket).toBe('mediaAssets');

    await act(async () => {
      await result.current.goBack();
    });
    expect(result.current.viewMode).toBe('quickSweep');
    expect(result.current.activeBucket).toBe('mediaAssets');

    await act(async () => {
      await result.current.goBack();
    });
    expect(result.current.activeBucket).toBe('all');
    expect(result.current.canGoBack).toBe(false);
  });
});
