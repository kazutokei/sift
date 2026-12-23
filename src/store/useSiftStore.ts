import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getFolderName, normalizeFolderKey } from '../lib/format';
import * as tauri from '../lib/tauri';
import type {
  AccessCheckResult,
  AppConfig,
  BucketFilter,
  BucketSummary,
  DefaultFolders,
  DuplicateGroup,
  FileCategory,
  PinnedDestination,
  ScanProgress,
  ScanResult,
  ScannedFile,
  SortRule,
  ToastItem,
  UndoItem,
  UndoStatus,
  ViewMode,
} from '../types/sift';

const DEFAULT_CONFIG: AppConfig = {
  pinnedDestinations: [],
  recentFolders: [],
  largeFileThresholdBytes: 104_857_600,
  includeSubfolders: false,
  skipSystemJunk: true,
  staleDaysThreshold: 90,
  rules: [],
  onboardingCompleted: false,
};

const MAX_RECENT_FOLDERS = 8;
const MAX_PINNED_DESTINATIONS = 9;
const ALL_CATEGORIES: FileCategory[] = [
  'installers',
  'archives',
  'mediaAssets',
  'documents',
  'other',
];

function errorToMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  return 'An unexpected error occurred.';
}

function summarizeFiles(files: ScannedFile[]): {
  bucketSummaries: BucketSummary[];
  largeCount: number;
  largeBytes: number;
  staleCount: number;
  staleBytes: number;
} {
  const counts = new Map<FileCategory, number>();
  const totals = new Map<FileCategory, number>();
  for (const cat of ALL_CATEGORIES) {
    counts.set(cat, 0);
    totals.set(cat, 0);
  }

  let largeCount = 0;
  let largeBytes = 0;
  let staleCount = 0;
  let staleBytes = 0;
  for (const file of files) {
    counts.set(file.category, (counts.get(file.category) ?? 0) + 1);
    totals.set(file.category, (totals.get(file.category) ?? 0) + file.sizeBytes);
    if (file.isLarge) {
      largeCount += 1;
      largeBytes += file.sizeBytes;
    }
    if (file.isStale) {
      staleCount += 1;
      staleBytes += file.sizeBytes;
    }
  }

  const bucketSummaries: BucketSummary[] = ALL_CATEGORIES.map((category) => ({
    category,
    count: counts.get(category) ?? 0,
    totalBytes: totals.get(category) ?? 0,
  }));

  return { bucketSummaries, largeCount, largeBytes, staleCount, staleBytes };
}

function removePathsFromScanResult(
  prev: ScanResult | null,
  removedPaths: Set<string>,
): ScanResult | null {
  if (!prev || removedPaths.size === 0) return prev;
  const files = prev.files.filter((f) => !removedPaths.has(f.path));
  const { bucketSummaries, largeCount, largeBytes, staleCount, staleBytes } = summarizeFiles(files);

  const duplicates: DuplicateGroup[] = prev.duplicates
    .map((group) => {
      const remaining = group.files.filter((f) => !removedPaths.has(f.path));
      if (remaining.length < 2) return null;
      return {
        ...group,
        files: remaining,
        reclaimableBytes: (remaining.length - 1) * group.sizeBytes,
      };
    })
    .filter((g): g is DuplicateGroup => g !== null);

  const duplicateReclaimableBytes = duplicates.reduce((sum, g) => sum + g.reclaimableBytes, 0);

  return {
    ...prev,
    files,
    bucketSummaries,
    largeCount,
    largeBytes,
    staleCount,
    staleBytes,
    duplicates,
    duplicateReclaimableBytes,
  };
}

function renamePathInScanResult(
  prev: ScanResult | null,
  originalPath: string,
  currentPath: string,
): ScanResult | null {
  if (!prev) return prev;
  const nextName = getFolderName(currentPath);
  const dotIdx = nextName.lastIndexOf('.');
  const nextExt = dotIdx > 0 ? nextName.slice(dotIdx + 1).toLowerCase() : '';

  const updateFile = (f: ScannedFile): ScannedFile =>
    f.path === originalPath ? { ...f, path: currentPath, name: nextName, extension: nextExt } : f;

  return {
    ...prev,
    files: prev.files.map(updateFile),
    duplicates: prev.duplicates.map((g) => ({
      ...g,
      files: g.files.map(updateFile),
    })),
  };
}

interface NavSnapshot {
  folder: string | null;
  viewMode: ViewMode;
  activeBucket: BucketFilter;
}

const MAX_NAV_HISTORY = 30;

export interface RenameOutcome {
  ok: boolean;
  item?: UndoItem;
  error?: string;
}

export function useSiftStore() {
  const [activeFolder, setActiveFolder] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState<ScanProgress | null>(null);
  const [viewMode, setViewModeState] = useState<ViewMode>('quickSweep');
  const [activeBucket, setActiveBucketState] = useState<BucketFilter>('all');
  const [navHistory, setNavHistory] = useState<NavSnapshot[]>([]);
  const [triageState, setTriageState] = useState<{ queue: string[]; index: number }>({
    queue: [],
    index: 0,
  });
  const triageQueue = triageState.queue;
  const triageIndex = triageState.index;
  const [keepByFolder, setKeepByFolder] = useState<Record<string, Set<string>>>({});
  const [reclaimedBytes, setReclaimedBytes] = useState(0);
  const [undoStatus, setUndoStatus] = useState<UndoStatus>({ count: 0, latestLabel: null });
  const [config, setConfig] = useState<AppConfig>(DEFAULT_CONFIG);
  const [configLoaded, setConfigLoaded] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [onboardingStep, setOnboardingStep] = useState<1 | 2>(1);
  const [defaultFolders, setDefaultFolders] = useState<DefaultFolders>({
    downloads: null,
    desktop: null,
    documents: null,
  });
  const [activity, setActivity] = useState<ToastItem[]>([]);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const configRef = useRef<AppConfig>(DEFAULT_CONFIG);
  configRef.current = config;

  const activeFolderRef = useRef<string | null>(null);
  activeFolderRef.current = activeFolder;

  const viewModeRef = useRef<ViewMode>('quickSweep');
  viewModeRef.current = viewMode;

  const activeBucketRef = useRef<BucketFilter>('all');
  activeBucketRef.current = activeBucket;

  const navHistoryRef = useRef<NavSnapshot[]>([]);
  navHistoryRef.current = navHistory;

  const scanResultRef = useRef<ScanResult | null>(null);
  scanResultRef.current = scanResult;

  const scanRequestIdRef = useRef(0);
  const isScanningRef = useRef(false);
  isScanningRef.current = isScanning;
  const toastCounterRef = useRef(0);
  const toastTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const pushNavHistory = useCallback(() => {
    const snapshot: NavSnapshot = {
      folder: activeFolderRef.current,
      viewMode: viewModeRef.current,
      activeBucket: activeBucketRef.current,
    };
    setNavHistory((prev) => {
      const last = prev[prev.length - 1];
      if (
        last &&
        last.folder === snapshot.folder &&
        last.viewMode === snapshot.viewMode &&
        last.activeBucket === snapshot.activeBucket
      ) {
        return prev;
      }
      return [...prev.slice(-(MAX_NAV_HISTORY - 1)), snapshot];
    });
  }, []);

  const setViewMode = useCallback(
    (mode: ViewMode, opts?: { recordHistory?: boolean }) => {
      if (mode === viewModeRef.current) return;
      if (opts?.recordHistory !== false) {
        pushNavHistory();
      }
      setViewModeState(mode);
    },
    [pushNavHistory],
  );

  const setActiveBucket = useCallback(
    (bucket: BucketFilter, opts?: { recordHistory?: boolean }) => {
      if (bucket === activeBucketRef.current) return;
      if (opts?.recordHistory !== false) {
        pushNavHistory();
      }
      setActiveBucketState(bucket);
    },
    [pushNavHistory],
  );

  const dismissToast = useCallback((id: string) => {
    const timer = toastTimersRef.current.get(id);
    if (timer !== undefined) {
      clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (message: string, variant: ToastItem['variant'] = 'info') => {
      toastCounterRef.current += 1;
      const id = `toast-${toastCounterRef.current}-${Date.now()}`;
      setActivity((prev) => [{ id, message, variant }, ...prev.slice(0, 49)]);
      setToasts((prev) => {
        const next = [...prev.slice(-1), { id, message, variant }];
        for (const dropped of prev.slice(0, Math.max(0, prev.length - 1))) {
          const timer = toastTimersRef.current.get(dropped.id);
          if (timer !== undefined) {
            clearTimeout(timer);
            toastTimersRef.current.delete(dropped.id);
          }
        }
        return next;
      });
      const durationMs = variant === 'error' ? 6000 : variant === 'warning' ? 3500 : 2200;
      const timer = setTimeout(() => {
        toastTimersRef.current.delete(id);
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, durationMs);
      toastTimersRef.current.set(id, timer);
      return id;
    },
    [],
  );

  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      for (const timer of timers.values()) {
        clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  // Load initial config, default folders, undo status, and subscribe to scan progress.
  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | null = null;

    Promise.all([
      tauri.getConfig().catch(() => DEFAULT_CONFIG),
      tauri.getDefaultFolders().catch(() => ({
        downloads: null,
        desktop: null,
        documents: null,
      })),
      tauri.getUndoStatus().catch(() => ({ count: 0, latestLabel: null })),
    ]).then(([loadedConfig, defaults, status]) => {
      if (!active) return;
      setConfig(loadedConfig);
      configRef.current = loadedConfig;
      setConfigLoaded(true);
      setShowOnboarding(!loadedConfig.onboardingCompleted);
      setDefaultFolders(defaults);
      setUndoStatus(status);
    });

    tauri
      .onScanProgress((progress) => {
        if (!active || !isScanningRef.current) return;
        setScanProgress(progress);
      })
      .then((fn) => {
        if (active) {
          unlisten = fn;
        } else {
          fn();
        }
      })
      .catch(() => {
        // Ignore event subscription errors in non-Tauri environments.
      });

    return () => {
      active = false;
      if (unlisten) unlisten();
    };
  }, []);

  const pendingSave = useRef(Promise.resolve());
  const persistConfig = useCallback(
    async (next: AppConfig) => {
      setConfig(next);
      configRef.current = next;
      try {
        const save = pendingSave.current.then(() => tauri.updateConfig(next));
        pendingSave.current = save.catch(() => {});
        await save;
      } catch (err) {
        pushToast(`Failed to save settings: ${errorToMessage(err)}`, 'error');
      }
    },
    [pushToast],
  );

  const runScan = useCallback(
    async (folderPath: string, opts?: AppConfig) => {
      const requestId = ++scanRequestIdRef.current;
      const cfg = opts ?? configRef.current;
      setIsScanning(true);
      setScanProgress({ stage: 'scanning', current: 0, total: 0 });

      try {
        const result = await tauri.startScan(folderPath, {
          includeSubfolders: cfg.includeSubfolders,
          skipSystemJunk: cfg.skipSystemJunk,
          largeFileThresholdBytes: cfg.largeFileThresholdBytes,
          staleDaysThreshold: cfg.staleDaysThreshold,
        });
        if (requestId !== scanRequestIdRef.current) return result;
        setScanResult(result);
        setActiveFolder(folderPath);
        return result;
      } catch (err) {
        if (requestId !== scanRequestIdRef.current) return null;
        const msg = errorToMessage(err);
        if (msg.toLowerCase() !== 'cancelled') {
          pushToast(`Scan failed: ${msg}`, 'error');
        }
        return null;
      } finally {
        if (requestId === scanRequestIdRef.current) {
          setIsScanning(false);
          setScanProgress(null);
        }
      }
    },
    [pushToast],
  );

  const openFolder = useCallback(
    async (folderPath: string, opts?: { recordHistory?: boolean }) => {
      const trimmed = folderPath.trim();
      if (!trimmed) return;

      const prevFolder = activeFolderRef.current;
      const isSameFolder =
        prevFolder !== null && normalizeFolderKey(prevFolder) === normalizeFolderKey(trimmed);

      if (!isSameFolder && opts?.recordHistory !== false && prevFolder !== null) {
        pushNavHistory();
      }

      setActiveFolder(trimmed);
      if (!isSameFolder) {
        setScanResult(null);
        setActiveBucketState('all');
        setViewModeState('quickSweep');
        setTriageState({ queue: [], index: 0 });
      }

      const prevCfg = configRef.current;
      const normalized = normalizeFolderKey(trimmed);
      const nextRecent = [
        trimmed,
        ...prevCfg.recentFolders.filter((f) => normalizeFolderKey(f) !== normalized),
      ].slice(0, MAX_RECENT_FOLDERS);

      if (
        nextRecent.length !== prevCfg.recentFolders.length ||
        nextRecent.some((f, i) => f !== prevCfg.recentFolders[i])
      ) {
        void persistConfig({ ...prevCfg, recentFolders: nextRecent });
      }

      await runScan(trimmed, prevCfg);
    },
    [persistConfig, pushNavHistory, runScan],
  );

  const goBack = useCallback(async () => {
    const history = navHistoryRef.current;
    if (history.length === 0) return;

    const prev = history[history.length - 1];
    setNavHistory((list) => list.slice(0, -1));

    const curFolder = activeFolderRef.current;
    const folderChanged =
      (prev.folder === null) !== (curFolder === null) ||
      (prev.folder !== null &&
        curFolder !== null &&
        normalizeFolderKey(prev.folder) !== normalizeFolderKey(curFolder));

    if (folderChanged) {
      if (prev.folder === null) {
        scanRequestIdRef.current += 1;
        void tauri.cancelScan().catch(() => {});
        setActiveFolder(null);
        setScanResult(null);
        setIsScanning(false);
        setScanProgress(null);
        setTriageState({ queue: [], index: 0 });
        setActiveBucketState(prev.activeBucket);
        setViewModeState(prev.viewMode);
      } else {
        const expectedReqId = scanRequestIdRef.current + 1;
        setActiveBucketState(prev.activeBucket);
        setViewModeState(prev.viewMode);
        await openFolder(prev.folder, { recordHistory: false });
        if (scanRequestIdRef.current !== expectedReqId) return;
        setActiveBucketState(prev.activeBucket);
        setViewModeState(prev.viewMode);
        if (prev.viewMode === 'rapidTriage' && scanResultRef.current) {
          const restored = scanResultRef.current.files.map((f) => f.path);
          if (restored.length > 0) {
            setTriageState({ queue: restored, index: 0 });
          }
        }
      }
      return;
    }

    setActiveBucketState(prev.activeBucket);
    setViewModeState(prev.viewMode);
  }, [openFolder]);

  const rescan = useCallback(async () => {
    const folder = activeFolderRef.current;
    if (!folder) return;
    await runScan(folder);
  }, [runScan]);

  const cancelScan = useCallback(async () => {
    try {
      await tauri.cancelScan();
    } catch {
      // Ignore cancel errors if scan already finished.
    }
  }, []);

  const pickFolder = useCallback(async (title?: string): Promise<string | null> => {
    try {
      return await tauri.pickFolderDialog(title);
    } catch (err) {
      pushToast(`Failed to open folder picker: ${errorToMessage(err)}`, 'error');
      return null;
    }
  }, [pushToast]);

  const activeFolderKey = activeFolder ? normalizeFolderKey(activeFolder) : null;

  const keptPaths = useMemo(() => {
    if (!activeFolderKey) return new Set<string>();
    return keepByFolder[activeFolderKey] ?? new Set<string>();
  }, [activeFolderKey, keepByFolder]);

  const remainingCount = useMemo(() => {
    if (!scanResult) return 0;
    let count = 0;
    for (const file of scanResult.files) {
      if (!keptPaths.has(file.path)) count += 1;
    }
    return count;
  }, [scanResult, keptPaths]);

  const keepFiles = useCallback(
    (paths: string[]) => {
      if (!activeFolderKey || paths.length === 0) return;
      const removed = new Set(paths);
      setKeepByFolder((prev) => {
        const nextSet = new Set(prev[activeFolderKey] ?? []);
        for (const p of paths) nextSet.add(p);
        return { ...prev, [activeFolderKey]: nextSet };
      });
      setTriageState((prev) => {
        if (prev.queue.length === 0) return prev;
        const nextQueue = prev.queue.filter((p) => !removed.has(p));
        const nextIndex = nextQueue.length === 0 ? 0 : Math.min(prev.index, nextQueue.length - 1);
        return { queue: nextQueue, index: nextIndex };
      });
    },
    [activeFolderKey],
  );

  const removeFromQueue = useCallback((removed: Set<string>) => {
    if (removed.size === 0) return;
    setTriageState((prev) => {
      if (prev.queue.length === 0) return prev;
      const nextQueue = prev.queue.filter((p) => !removed.has(p));
      const nextIndex = nextQueue.length === 0 ? 0 : Math.min(prev.index, nextQueue.length - 1);
      return { queue: nextQueue, index: nextIndex };
    });
  }, []);

  const pruneKeptPaths = useCallback(
    (removed: Set<string>) => {
      if (!activeFolderKey || removed.size === 0) return;
      setKeepByFolder((prev) => {
        const existing = prev[activeFolderKey];
        if (!existing) return prev;
        let changed = false;
        const nextSet = new Set(existing);
        for (const p of removed) {
          if (nextSet.delete(p)) changed = true;
        }
        return changed ? { ...prev, [activeFolderKey]: nextSet } : prev;
      });
    },
    [activeFolderKey],
  );

  const skipCurrent = useCallback((path?: string) => {
    setTriageState((prev) => {
      if (prev.queue.length <= 1) return prev;
      const target = path ?? prev.queue[Math.min(prev.index, prev.queue.length - 1)];
      if (!target) return prev;
      const idx = prev.queue.indexOf(target);
      if (idx === -1) return prev;
      const rest = prev.queue.filter((_, i) => i !== idx);
      const nextQueue = [...rest, target];
      const nextIndex =
        prev.index >= nextQueue.length - 1 ? 0 : Math.min(prev.index, nextQueue.length - 1);
      return { queue: nextQueue, index: nextIndex };
    });
  }, []);

  const prevTriageItem = useCallback(() => {
    setTriageState((prev) => {
      const len = prev.queue.length;
      if (len <= 1) return prev.index === 0 ? prev : { ...prev, index: 0 };
      return { ...prev, index: (prev.index - 1 + len) % len };
    });
  }, []);

  const nextTriageItem = useCallback(() => {
    setTriageState((prev) => {
      const len = prev.queue.length;
      if (len <= 1) return prev.index === 0 ? prev : { ...prev, index: 0 };
      return { ...prev, index: (prev.index + 1) % len };
    });
  }, []);

  const startTriageWith = useCallback(
    (paths: string[]) => {
      if (paths.length === 0) return;
      if (viewModeRef.current !== 'rapidTriage') {
        pushNavHistory();
      }
      setTriageState({ queue: paths, index: 0 });
      setViewModeState('rapidTriage');
    },
    [pushNavHistory],
  );

  const moveFiles = useCallback(
    async (sources: string[], destDir: string) => {
      const rootFolder = scanResultRef.current?.rootPath ?? activeFolderRef.current ?? '';
      if (sources.length === 0) return null;

      try {
        const result = await tauri.moveFiles(sources, destDir, rootFolder);
        setUndoStatus(result.undoStatus);

        const removed = new Set<string>();
        for (const item of result.succeeded) {
          removed.add(item.originalPath);
        }
        const notFoundErrors = result.failed.filter((f) => f.notFound);
        for (const err of notFoundErrors) {
          removed.add(err.path);
        }

        if (removed.size > 0) {
          setScanResult((prev) => removePathsFromScanResult(prev, removed));
          removeFromQueue(removed);
          pruneKeptPaths(removed);
        }

        if (result.succeeded.length > 0) {
          const n = result.succeeded.length;
          pushToast(
            `Moved ${n} ${n === 1 ? 'file' : 'files'} to ${getFolderName(destDir)}.`,
            'success',
          );
        }
        if (result.skippedSameFolder.length > 0) {
          const n = result.skippedSameFolder.length;
          pushToast(
            `Skipped ${n} ${n === 1 ? 'file' : 'files'} already in ${getFolderName(destDir)}.`,
            'warning',
          );
        }
        if (result.failed.length > 0) {
          const first = result.failed[0];
          const suffix =
            result.failed.length > 1 ? ` (+${result.failed.length - 1} more)` : '';
          pushToast(`${first.message}: ${getFolderName(first.path)}${suffix}`, 'error');
        }

        return result;
      } catch (err) {
        pushToast(`Move failed: ${errorToMessage(err)}`, 'error');
        return null;
      }
    },
    [pushToast, removeFromQueue, pruneKeptPaths],
  );

  const renameFile = useCallback(
    async (src: string, newName: string): Promise<RenameOutcome> => {
      const rootFolder = scanResultRef.current?.rootPath ?? activeFolderRef.current ?? '';
      try {
        const [item, status] = await tauri.renameFile(src, newName, rootFolder);
        setUndoStatus(status);
        setScanResult((prev) => renamePathInScanResult(prev, item.originalPath, item.currentPath));
        setTriageState((prev) => ({
          ...prev,
          queue: prev.queue.map((p) => (p === item.originalPath ? item.currentPath : p)),
        }));
        if (activeFolderKey) {
          setKeepByFolder((prev) => {
            const existing = prev[activeFolderKey];
            if (!existing || !existing.has(item.originalPath)) return prev;
            const nextSet = new Set(existing);
            nextSet.delete(item.originalPath);
            nextSet.add(item.currentPath);
            return { ...prev, [activeFolderKey]: nextSet };
          });
        }
        pushToast(`Renamed to ${getFolderName(item.currentPath)}.`, 'success');
        return { ok: true, item };
      } catch (err) {
        const message = errorToMessage(err);
        if (message.toLowerCase().includes('not found')) {
          const removed = new Set([src]);
          setScanResult((prev) => removePathsFromScanResult(prev, removed));
          removeFromQueue(removed);
        }
        return { ok: false, error: message };
      }
    },
    [activeFolderKey, pushToast, removeFromQueue],
  );

  const trashFiles = useCallback(
    async (sources: string[]) => {
      if (sources.length === 0) return null;
      try {
        const result = await tauri.trashFiles(sources);
        if (result.reclaimedBytes > 0) {
          setReclaimedBytes((prev) => prev + result.reclaimedBytes);
        }

        const removed = new Set<string>(result.trashed);
        for (const err of result.failed) {
          if (err.notFound) removed.add(err.path);
        }

        if (removed.size > 0) {
          setScanResult((prev) => removePathsFromScanResult(prev, removed));
          removeFromQueue(removed);
          pruneKeptPaths(removed);
        }

        if (result.trashed.length > 0) {
          const n = result.trashed.length;
          pushToast(
            `Moved ${n} ${n === 1 ? 'file' : 'files'} to the Recycle Bin.`,
            'success',
          );
        }
        if (result.failed.length > 0) {
          const first = result.failed[0];
          const suffix =
            result.failed.length > 1 ? ` (+${result.failed.length - 1} more)` : '';
          pushToast(`${first.message}: ${getFolderName(first.path)}${suffix}`, 'error');
        }

        return result;
      } catch (err) {
        pushToast(`Trash failed: ${errorToMessage(err)}`, 'error');
        return null;
      }
    },
    [pushToast, removeFromQueue, pruneKeptPaths],
  );

  const undoLast = useCallback(async () => {
    try {
      const outcome = await tauri.undoLast();
      setUndoStatus(outcome.undoStatus);

      const notFoundPaths = new Set(
        outcome.failed.filter((f) => f.notFound).map((f) => f.path),
      );
      if (notFoundPaths.size > 0) {
        setScanResult((prev) => removePathsFromScanResult(prev, notFoundPaths));
      }

      if (outcome.failed.length > 0) {
        const first = outcome.failed[0];
        pushToast(`Undo issue: ${first.message}`, 'warning');
      } else if (outcome.restored.length > 0) {
        const n = outcome.restored.length;
        pushToast(
          outcome.kind === 'rename'
            ? 'Undid rename.'
            : `Restored ${n} ${n === 1 ? 'file' : 'files'}.`,
          'success',
        );
      }

      if (outcome.kind === 'rename' && outcome.restored.length > 0) {
        const remap = new Map(outcome.restored.map((item) => [item.originalPath, item.currentPath]));
        setTriageState((prev) => ({
          ...prev,
          queue: prev.queue.map((p) => remap.get(p) ?? p),
        }));
        if (activeFolderKey) {
          setKeepByFolder((prev) => {
            const existing = prev[activeFolderKey];
            if (!existing) return prev;
            let changed = false;
            const nextSet = new Set<string>();
            for (const p of existing) {
              const mapped = remap.get(p);
              if (mapped) {
                nextSet.add(mapped);
                changed = true;
              } else {
                nextSet.add(p);
              }
            }
            return changed ? { ...prev, [activeFolderKey]: nextSet } : prev;
          });
        }
      }

      const active = activeFolderRef.current;
      if (active) {
        const activeKey = normalizeFolderKey(active);
        const affectsActive = outcome.restored.some(
          (item) => normalizeFolderKey(item.rootFolder) === activeKey,
        );
        if (affectsActive) {
          await runScan(active);
        }
      }

      return outcome;
    } catch (err) {
      pushToast(errorToMessage(err), 'error');
      return null;
    }
  }, [pushToast, runScan]);

  const updateSettings = useCallback(
    async (
      partial: Partial<
        Pick<
          AppConfig,
          | 'largeFileThresholdBytes'
          | 'staleDaysThreshold'
          | 'includeSubfolders'
          | 'skipSystemJunk'
        >
      >,
    ) => {
      const next: AppConfig = { ...configRef.current, ...partial };
      await persistConfig(next);
      const folder = activeFolderRef.current;
      if (folder) {
        await runScan(folder, next);
      }
    },
    [persistConfig, runScan],
  );

  const trashEmptyFolders = useCallback(
    async (paths: string[]) => {
      if (paths.length === 0) return null;
      try {
        const result = await tauri.trashFiles(paths, configRef.current.skipSystemJunk);
        const removed = new Set<string>(result.trashed);
        for (const err of result.failed) {
          if (err.notFound) removed.add(err.path);
        }
        if (removed.size > 0) {
          setScanResult((prev) =>
            prev
              ? {
                  ...prev,
                  emptyFolders: prev.emptyFolders.filter((f) => !removed.has(f.path)),
                }
              : prev,
          );
        }
        if (result.trashed.length > 0) {
          const n = result.trashed.length;
          pushToast(
            `Moved ${n} empty ${n === 1 ? 'folder' : 'folders'} to the Recycle Bin.`,
            'success',
          );
        }
        if (result.failed.length > 0) {
          const first = result.failed[0];
          pushToast(`${first.message}: ${getFolderName(first.path)}`, 'error');
        }
        return result;
      } catch (err) {
        pushToast(`Trash failed: ${errorToMessage(err)}`, 'error');
        return null;
      }
    },
    [pushToast],
  );

  const addRule = useCallback(
    async (rule: Omit<SortRule, 'id'>) => {
      const prev = configRef.current;
      const nextRule: SortRule = {
        ...rule,
        id: `rule-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      };
      await persistConfig({ ...prev, rules: [...prev.rules, nextRule] });
    },
    [persistConfig],
  );

  const updateRule = useCallback(
    async (rule: SortRule) => {
      const prev = configRef.current;
      await persistConfig({
        ...prev,
        rules: prev.rules.map((r) => (r.id === rule.id ? rule : r)),
      });
    },
    [persistConfig],
  );

  const deleteRule = useCallback(
    async (id: string) => {
      const prev = configRef.current;
      await persistConfig({
        ...prev,
        rules: prev.rules.filter((r) => r.id !== id),
      });
    },
    [persistConfig],
  );

  const addPinnedDestination = useCallback(
    async (path: string, label?: string) => {
      const prev = configRef.current;
      if (prev.pinnedDestinations.length >= MAX_PINNED_DESTINATIONS) {
        pushToast(`Maximum of ${MAX_PINNED_DESTINATIONS} pinned destinations reached.`, 'warning');
        return;
      }
      const trimmedPath = path.trim();
      if (!trimmedPath) return;
      const nextPin: PinnedDestination = {
        id: `pin-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        label: label?.trim() || getFolderName(trimmedPath),
        path: trimmedPath,
      };
      await persistConfig({
        ...prev,
        pinnedDestinations: [...prev.pinnedDestinations, nextPin],
      });
    },
    [persistConfig, pushToast],
  );

  const removePinnedDestination = useCallback(
    async (id: string) => {
      const prev = configRef.current;
      await persistConfig({
        ...prev,
        pinnedDestinations: prev.pinnedDestinations.filter((p) => p.id !== id),
      });
    },
    [persistConfig],
  );

  const reorderPinnedDestinations = useCallback(
    async (ordered: PinnedDestination[]) => {
      const prev = configRef.current;
      await persistConfig({
        ...prev,
        pinnedDestinations: ordered.slice(0, MAX_PINNED_DESTINATIONS),
      });
    },
    [persistConfig],
  );

  const completeOnboarding = useCallback(async () => {
    setShowOnboarding(false);
    const prev = configRef.current;
    if (!prev.onboardingCompleted) {
      await persistConfig({ ...prev, onboardingCompleted: true });
    }
  }, [persistConfig]);

  const reopenOnboarding = useCallback((step: 1 | 2 = 1) => {
    setOnboardingStep(step);
    setShowOnboarding(true);
  }, []);

  const testFolderAccess = useCallback(async (folderPath: string): Promise<AccessCheckResult> => {
    try {
      return await tauri.testFolderAccess(folderPath);
    } catch (err) {
      return {
        ok: false,
        exePath: '',
        blockedBySecurity: false,
        message: errorToMessage(err),
      };
    }
  }, []);

  const clearRecentFolders = useCallback(
    () => persistConfig({ ...configRef.current, recentFolders: [] }),
    [persistConfig],
  );

  const setTriageIndex = useCallback((next: number | ((idx: number) => number)) => {
    setTriageState((prev) => ({
      ...prev,
      index: typeof next === 'function' ? next(prev.index) : next,
    }));
  }, []);

  return {
    activeFolder,
    scanResult,
    isScanning,
    scanProgress,
    viewMode,
    activeBucket,
    canGoBack: navHistory.length > 0,
    triageQueue,
    triageIndex,
    keepByFolder,
    keptPaths,
    remainingCount,
    reclaimedBytes,
    undoStatus,
    config,
    configLoaded,
    showOnboarding,
    onboardingStep,
    defaultFolders,
    activity,
    toasts,
    completeOnboarding,
    reopenOnboarding,
    testFolderAccess,
    openFolder,
    goBack,
    rescan,
    cancelScan,
    setViewMode,
    setActiveBucket,
    keepFiles,
    skipCurrent,
    prevTriageItem,
    nextTriageItem,
    setTriageIndex,
    moveFiles,
    renameFile,
    trashFiles,
    trashEmptyFolders,
    undoLast,
    startTriageWith,
    clearRecentFolders,
    updateSettings,
    addRule,
    updateRule,
    deleteRule,
    addPinnedDestination,
    removePinnedDestination,
    reorderPinnedDestinations,
    pickFolder,
    pushToast,
    dismissToast,
  };
}

export type SiftStore = ReturnType<typeof useSiftStore>;
