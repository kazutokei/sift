import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  Archive,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Eye,
  File,
  FileText,
  FileAudio,
  FileVideo,
  FolderInput,
  FolderSearch,
  FolderX,
  HardDrive,
  Image as ImageIcon,
  Layers,
  Loader2,
  Package,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { isEditableTarget } from '../hooks/useTriageShortcuts';
import {
  BUCKET_LABELS,
  CATEGORY_LABELS,
  formatBytes,
  formatDate,
  getRelativeSubfolder,
} from '../lib/format';
import { toAssetUrl } from '../lib/tauri';
import type {
  BucketFilter,
  FileCategory,
  PinnedDestination,
  ScanProgress,
  ScanResult,
  ScannedFile,
  SortKey,
  SortRule,
} from '../types/sift';
import { DuplicateGroups } from './DuplicateGroups';
import { EmptyFoldersView } from './EmptyFoldersView';
import { getPreviewKind, isMediaExtension, PreviewCanvas } from './PreviewCanvas';
import { SmartRulesPanel } from './SmartRulesPanel';

interface QuickSweepProps {
  scanResult: ScanResult | null;
  activeBucket: BucketFilter;
  onBucketChange: (bucket: BucketFilter) => void;
  keptPaths: Set<string>;
  isScanning: boolean;
  scanProgress: ScanProgress | null;
  onCancelScan: () => void;
  onMoveSelected: (paths: string[], destDir: string) => Promise<unknown> | void;
  onTrashSelected: (paths: string[]) => Promise<unknown> | void;
  onTrashEmptyFolders?: (paths: string[]) => Promise<unknown> | void;
  onTriageSelected: (paths: string[]) => void;
  onOpenFile: (path: string) => void;
  onRevealFile: (path: string) => void;
  pinnedDestinations: PinnedDestination[];
  onPickMoveDestination: () => Promise<string | null> | string | null | void;
  rules?: SortRule[];
  onAddRule?: (rule: Omit<SortRule, 'id'>) => Promise<void> | void;
  onUpdateRule?: (rule: SortRule) => Promise<void> | void;
  onDeleteRule?: (id: string) => Promise<void> | void;
}

const CATEGORY_ICONS: Record<FileCategory, typeof File> = {
  installers: Package,
  archives: Archive,
  mediaAssets: ImageIcon,
  documents: FileText,
  other: File,
};

function sortFiles(files: ScannedFile[], sortKey: SortKey): ScannedFile[] {
  const copy = [...files];
  switch (sortKey) {
    case 'newest':
      copy.sort((a, b) => b.modifiedMs - a.modifiedMs || a.name.localeCompare(b.name));
      break;
    case 'oldest':
      copy.sort((a, b) => a.modifiedMs - b.modifiedMs || a.name.localeCompare(b.name));
      break;
    case 'largest':
      copy.sort((a, b) => b.sizeBytes - a.sizeBytes || a.name.localeCompare(b.name));
      break;
    case 'name':
      copy.sort((a, b) => a.name.localeCompare(b.name));
      break;
  }
  return copy;
}

function getBucketCountAndBytes(
  scanResult: ScanResult,
  bucket: BucketFilter,
): { count: number; bytes: number } {
  if (bucket === 'all') {
    return {
      count: scanResult.files.length,
      bytes: scanResult.files.reduce((sum, f) => sum + f.sizeBytes, 0),
    };
  }
  if (bucket === 'duplicates') {
    return {
      count: scanResult.duplicates.length,
      bytes: scanResult.duplicateReclaimableBytes,
    };
  }
  if (bucket === 'large') {
    return {
      count: scanResult.largeCount,
      bytes: scanResult.largeBytes,
    };
  }
  if (bucket === 'stale') {
    return {
      count: scanResult.staleCount,
      bytes: scanResult.staleBytes,
    };
  }
  if (bucket === 'emptyFolders') {
    return {
      count: scanResult.emptyFolders.length,
      bytes: 0,
    };
  }
  if (bucket === 'rules') {
    return { count: 0, bytes: 0 };
  }
  const summary = scanResult.bucketSummaries.find((s) => s.category === bucket);
  return {
    count: summary?.count ?? 0,
    bytes: summary?.totalBytes ?? 0,
  };
}

function waitForMediaUnmount(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => setTimeout(resolve, 40));
    } else {
      setTimeout(resolve, 40);
    }
  });
}

export function QuickSweep({
  scanResult,
  activeBucket,
  onBucketChange,
  keptPaths,
  isScanning,
  scanProgress,
  onCancelScan,
  onMoveSelected,
  onTrashSelected,
  onTrashEmptyFolders,
  onTriageSelected,
  onOpenFile,
  onRevealFile,
  pinnedDestinations,
  onPickMoveDestination,
  rules = [],
  onAddRule,
  onUpdateRule,
  onDeleteRule,
}: QuickSweepProps) {
  const [sortKey, setSortKey] = useState<SortKey>('newest');
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const [anchorIndex, setAnchorIndex] = useState<number | null>(null);
  const [previewedPath, setPreviewedPath] = useState<string | null>(null);
  const [hoverPreview, setHoverPreview] = useState(true);
  const [releasingMedia, setReleasingMedia] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [confirmTrashBulk, setConfirmTrashBulk] = useState(false);
  const [moveMenuOpen, setMoveMenuOpen] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const moveMenuRef = useRef<HTMLDivElement>(null);
  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearHoverTimer = useCallback(() => {
    if (hoverTimerRef.current !== null) {
      clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearHoverTimer, [clearHoverTimer]);

  // Drop selections/preview for files that disappeared after move/trash/rescan.
  useEffect(() => {
    if (!scanResult) {
      setSelectedPaths(new Set());
      setAnchorIndex(null);
      setPreviewedPath(null);
      return;
    }
    const valid = new Set(scanResult.files.map((f) => f.path));
    setSelectedPaths((prev) => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Set<string>();
      for (const p of prev) {
        if (valid.has(p)) next.add(p);
        else changed = true;
      }
      return changed ? next : prev;
    });
    setPreviewedPath((prev) => (prev && valid.has(prev) ? prev : null));
  }, [scanResult]);

  // Reset range anchor and confirm state when bucket or sort changes.
  useEffect(() => {
    setAnchorIndex(null);
    setConfirmTrashBulk(false);
  }, [activeBucket, sortKey]);

  useEffect(() => {
    if (!confirmTrashBulk) return;
    const t = setTimeout(() => setConfirmTrashBulk(false), 4000);
    return () => clearTimeout(t);
  }, [confirmTrashBulk]);

  useEffect(() => {
    if (!moveMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (moveMenuRef.current && !moveMenuRef.current.contains(e.target as Node)) {
        setMoveMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoveMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [moveMenuOpen]);

  const fileMap = useMemo(() => {
    const map = new Map<string, ScannedFile>();
    if (scanResult) {
      for (const f of scanResult.files) map.set(f.path, f);
    }
    return map;
  }, [scanResult]);

  const filteredFiles = useMemo(() => {
    if (
      !scanResult ||
      activeBucket === 'duplicates' ||
      activeBucket === 'emptyFolders' ||
      activeBucket === 'rules'
    ) {
      return [];
    }
    const base =
      activeBucket === 'all'
        ? scanResult.files
        : activeBucket === 'large'
          ? scanResult.files.filter((f) => f.isLarge)
          : activeBucket === 'stale'
            ? scanResult.files.filter((f) => f.isStale)
            : scanResult.files.filter((f) => f.category === activeBucket);
    return sortFiles(base, sortKey);
  }, [scanResult, activeBucket, sortKey]);

  const activePreviewFile = useMemo(() => {
    if (activeBucket === 'duplicates') {
      if (previewedPath) {
        for (const group of scanResult?.duplicates ?? []) {
          const match = group.files.find((f) => f.path === previewedPath);
          if (match) return match;
        }
      }
      return scanResult?.duplicates[0]?.files[0] ?? null;
    }
    if (activeBucket === 'rules' || activeBucket === 'emptyFolders') {
      if (previewedPath && fileMap.has(previewedPath)) {
        return fileMap.get(previewedPath) ?? null;
      }
      return null;
    }
    if (previewedPath) {
      const match = filteredFiles.find((f) => f.path === previewedPath);
      if (match) return match;
    }
    return filteredFiles[0] ?? null;
  }, [previewedPath, fileMap, activeBucket, scanResult, filteredFiles]);

  const rowVirtualizer = useVirtualizer({
    count: filteredFiles.length,
    getScrollElement: () => scrollContainerRef.current,
    estimateSize: () => 52,
    overscan: 10,
    initialRect: { width: 800, height: 720 },
  });

  // Up/Down arrow navigation inside Quick Sweep list.
  useEffect(() => {
    if (activeBucket === 'duplicates' || filteredFiles.length === 0) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isEditableTarget(e.target)) return;
      if (document.querySelector('[role="dialog"]')) return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      const curIdx = activePreviewFile
        ? filteredFiles.findIndex((f) => f.path === activePreviewFile.path)
        : 0;
      const nextIdx =
        e.key === 'ArrowDown'
          ? Math.min(filteredFiles.length - 1, curIdx + 1)
          : Math.max(0, curIdx - 1);
      const nextFile = filteredFiles[nextIdx];
      if (nextFile) {
        clearHoverTimer();
        setPreviewedPath(nextFile.path);
        rowVirtualizer.scrollToIndex(nextIdx, { align: 'auto' });
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [activeBucket, filteredFiles, activePreviewFile, clearHoverTimer, rowVirtualizer]);

  const handleHoverPreview = useCallback(
    (path: string) => {
      if (!hoverPreview) return;
      clearHoverTimer();
      const target = fileMap.get(path);
      const kind = target ? getPreviewKind(target.extension, target.name) : 'metadata';
      const delayMs =
        kind === 'pdf' || kind === 'document' || kind === 'embeddedImage' || kind === 'video'
          ? 180
          : 80;
      hoverTimerRef.current = setTimeout(() => {
        setPreviewedPath(path);
      }, delayMs);
    },
    [hoverPreview, clearHoverTimer, fileMap],
  );

  const handleRowClick = (
    index: number,
    path: string,
    event: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean },
  ) => {
    clearHoverTimer();
    setPreviewedPath(path);

    if (event.shiftKey && anchorIndex !== null) {
      const start = Math.min(anchorIndex, index);
      const end = Math.max(anchorIndex, index);
      const rangePaths = filteredFiles.slice(start, end + 1).map((f) => f.path);
      setSelectedPaths((prev) => {
        const next = new Set(event.ctrlKey || event.metaKey ? prev : []);
        for (const p of rangePaths) next.add(p);
        return next;
      });
      return;
    }

    if (event.ctrlKey || event.metaKey) {
      setSelectedPaths((prev) => {
        const next = new Set(prev);
        if (next.has(path)) next.delete(path);
        else next.add(path);
        return next;
      });
      setAnchorIndex(index);
      return;
    }

    setAnchorIndex(index);
  };

  const handleToggleCheckbox = (index: number, path: string) => {
    setSelectedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
    setAnchorIndex(index);
  };

  const allVisibleSelected =
    filteredFiles.length > 0 && filteredFiles.every((f) => selectedPaths.has(f.path));

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedPaths(new Set());
    } else {
      setSelectedPaths(new Set(filteredFiles.map((f) => f.path)));
    }
  };

  const withMediaReleased = useCallback(
    async <T,>(paths: string[], fn: () => Promise<T> | T): Promise<T | undefined> => {
      if (releasingMedia || actionBusy) return undefined;
      setActionBusy(true);
      const touchesActiveMedia =
        activePreviewFile !== null &&
        isMediaExtension(activePreviewFile.extension) &&
        paths.includes(activePreviewFile.path);
      if (touchesActiveMedia) {
        setReleasingMedia(true);
        await waitForMediaUnmount();
      }
      try {
        return await fn();
      } finally {
        setReleasingMedia(false);
        setActionBusy(false);
      }
    },
    [releasingMedia, actionBusy, activePreviewFile],
  );

  const handleSingleFileTrash = async (file: ScannedFile) => {
    await withMediaReleased([file.path], () => onTrashSelected([file.path]));
  };

  const handleSingleFileMove = async (file: ScannedFile, destDir: string) => {
    await withMediaReleased([file.path], () => onMoveSelected([file.path], destDir));
  };

  const handleMoveTo = (destDir: string) => {
    setMoveMenuOpen(false);
    const list = Array.from(selectedPaths);
    if (list.length > 0) {
      void withMediaReleased(list, () => onMoveSelected(list, destDir));
    }
  };

  const handlePickAndMove = async () => {
    setMoveMenuOpen(false);
    const picked = await onPickMoveDestination();
    if (typeof picked === 'string' && picked.trim().length > 0) {
      const list = Array.from(selectedPaths);
      if (list.length > 0) {
        await withMediaReleased(list, () => onMoveSelected(list, picked));
      }
    }
  };

  const handleTriageFromFile = (file: ScannedFile) => {
    const baseList =
      activeBucket === 'duplicates'
        ? scanResult?.duplicates.flatMap((g) => g.files.map((f) => f.path)) ?? []
        : filteredFiles.map((f) => f.path);
    const idx = baseList.indexOf(file.path);
    if (idx > 0) {
      onTriageSelected([...baseList.slice(idx), ...baseList.slice(0, idx)]);
    } else if (baseList.length > 0) {
      onTriageSelected(baseList);
    } else {
      onTriageSelected([file.path]);
    }
  };

  if (!scanResult) {
    return null;
  }

  const primaryNav: { id: BucketFilter; label: string; icon: typeof File; count: number; bytes: number; isGroups?: boolean }[] = [
    {
      id: 'all',
      label: 'All files',
      icon: Layers,
      ...getBucketCountAndBytes(scanResult, 'all'),
    },
    {
      id: 'duplicates',
      label: 'Exact duplicates',
      icon: Copy,
      isGroups: true,
      ...getBucketCountAndBytes(scanResult, 'duplicates'),
    },
    {
      id: 'large',
      label: 'Large files',
      icon: HardDrive,
      ...getBucketCountAndBytes(scanResult, 'large'),
    },
    {
      id: 'stale',
      label: 'Old files',
      icon: Clock,
      ...getBucketCountAndBytes(scanResult, 'stale'),
    },
    {
      id: 'emptyFolders',
      label: 'Empty folders',
      icon: FolderX,
      count: scanResult.emptyFolders.length,
      bytes: 0,
    },
    {
      id: 'rules',
      label: 'Smart rules',
      icon: SlidersHorizontal,
      count: rules.length,
      bytes: 0,
    },
  ];

  const categoryNav: { id: BucketFilter; label: string; icon: typeof File; count: number; bytes: number }[] = [
    { id: 'installers', label: 'Installers', icon: Package, ...getBucketCountAndBytes(scanResult, 'installers') },
    { id: 'archives', label: 'Archives', icon: Archive, ...getBucketCountAndBytes(scanResult, 'archives') },
    { id: 'mediaAssets', label: 'Media & assets', icon: ImageIcon, ...getBucketCountAndBytes(scanResult, 'mediaAssets') },
    { id: 'documents', label: 'Documents', icon: FileText, ...getBucketCountAndBytes(scanResult, 'documents') },
    { id: 'other', label: 'Other', icon: File, ...getBucketCountAndBytes(scanResult, 'other') },
  ];

  const isCheckingDuplicates =
    scanProgress?.stage === 'sizing' ||
    scanProgress?.stage === 'partial_hash' ||
    scanProgress?.stage === 'full_hash';

  const isSpecialView =
    activeBucket === 'duplicates' ||
    activeBucket === 'emptyFolders' ||
    activeBucket === 'rules';

  const activeCount =
    activeBucket === 'duplicates'
      ? scanResult.duplicates.length
      : activeBucket === 'emptyFolders'
        ? scanResult.emptyFolders.length
        : activeBucket === 'rules'
          ? rules.length
          : filteredFiles.length;

  return (
    <div className="relative flex min-h-0 flex-1 overflow-hidden bg-[#141415]">
      {/* Left Sidebar: Graphite Buckets */}
      <aside
        aria-label="Buckets"
        className="flex w-56 shrink-0 flex-col overflow-y-auto border-r border-white/[0.08] bg-[#0f0f10] p-3"
      >
        <div className="px-2.5 pb-2 pt-1 text-xs font-medium text-[#85858b]">Buckets</div>

        <nav className="flex flex-col gap-0.5">
          {primaryNav.map((item) => {
            const Icon = item.icon;
            const active = activeBucket === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                title={
                  item.isGroups
                    ? `${formatBytes(item.bytes)} reclaimable`
                    : `${formatBytes(item.bytes)} total`
                }
                onClick={() => onBucketChange(item.id)}
                className={`flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] transition-colors duration-150 ${
                  active
                    ? 'active-surface font-medium text-[#ededed]'
                    : 'text-[#a1a1a6] hover:bg-[#19191b] hover:text-[#ededed]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0 text-[#85858b]" strokeWidth={1.5} />
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {active && (
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#e5a93c]"
                  />
                )}
                <span className="font-mono-num shrink-0 text-xs text-[#85858b]">
                  {item.count}
                </span>
              </button>
            );
          })}
        </nav>

        <div className="my-3 border-t border-white/[0.08]" />

        <div className="px-2.5 pb-2 text-xs font-medium text-[#85858b]">By type</div>

        <nav className="flex flex-col gap-0.5">
          {categoryNav.map((item) => {
            const Icon = item.icon;
            const active = activeBucket === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                title={`${formatBytes(item.bytes)} total`}
                onClick={() => onBucketChange(item.id)}
                className={`flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] transition-colors duration-150 ${
                  active
                    ? 'active-surface font-medium text-[#ededed]'
                    : 'text-[#a1a1a6] hover:bg-[#19191b] hover:text-[#ededed]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0 text-[#85858b]" strokeWidth={1.5} />
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {active && (
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#e5a93c]"
                  />
                )}
                <span className="font-mono-num shrink-0 text-xs text-[#85858b]">
                  {item.count}
                </span>
              </button>
            );
          })}
        </nav>

        <div className="mt-auto border-t border-white/[0.08] px-2.5 pt-3 text-[11px] text-[#85858b]">
          <div className="truncate font-mono-num">{scanResult.rootPath}</div>
          <div className="mt-1 font-mono-num">
            {formatBytes(scanResult.files.reduce((s, f) => s + f.sizeBytes, 0))} total
          </div>
        </div>
      </aside>

      {/* Center: Virtualized File List / Duplicate Groups */}
      <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        {isScanning && (
          <div className="flex h-9 shrink-0 items-center justify-between border-b border-white/[0.08] bg-[#19191b] px-4 text-xs text-[#a1a1a6]">
            <div className="flex items-center gap-2">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#e5a93c]" />
              <span>
                {isCheckingDuplicates ? 'Checking duplicates' : 'Rescanning folder'}
                {scanProgress && scanProgress.total > 0
                  ? ` · ${scanProgress.current} / ${scanProgress.total}`
                  : scanProgress && scanProgress.current > 0
                    ? ` · ${scanProgress.current}`
                    : ''}
              </span>
            </div>
            <button
              type="button"
              onClick={onCancelScan}
              className="rounded px-2 py-0.5 text-xs text-[#a1a1a6] hover:bg-[#232325] hover:text-[#ededed]"
            >
              Cancel
            </button>
          </div>
        )}

        {/* List Header */}
        <div className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-white/[0.08] bg-[#141415] px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <h2 className="truncate text-sm font-medium text-[#ededed]">
              {BUCKET_LABELS[activeBucket]}
            </h2>
            <span className="font-mono-num text-xs text-[#85858b]">
              {activeCount}
              {activeBucket === 'duplicates'
                ? activeCount === 1
                  ? ' group'
                  : ' groups'
                : activeBucket === 'rules'
                  ? activeCount === 1
                    ? ' rule'
                    : ' rules'
                  : ''}
            </span>
            {!isSpecialView && filteredFiles.length > 0 && (
              <button
                type="button"
                onClick={toggleSelectAll}
                className="ml-1 rounded px-2 py-1 text-xs text-[#a1a1a6] transition-colors duration-150 hover:bg-[#19191b] hover:text-[#ededed]"
              >
                {allVisibleSelected ? 'Clear selection' : `Select all (${filteredFiles.length})`}
              </button>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              role="switch"
              aria-checked={hoverPreview}
              onClick={() => setHoverPreview((v) => !v)}
              title="Preview files when hovering rows"
              className={`flex h-7 items-center gap-1.5 rounded-md border px-2 text-xs transition-colors duration-150 ${
                hoverPreview
                  ? 'border-white/[0.14] bg-[#232325] text-[#ededed]'
                  : 'border-white/[0.08] bg-[#19191b] text-[#85858b] hover:text-[#a1a1a6]'
              }`}
            >
              <Eye className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span>Hover</span>
            </button>

            {!isSpecialView && (
              <select
                aria-label="Sort files"
                value={sortKey}
                onChange={(e) => setSortKey(e.target.value as SortKey)}
                className="h-7 rounded-md border border-white/[0.08] bg-[#19191b] px-2 text-xs text-[#ededed] outline-none focus:border-[#e5a93c]/60"
              >
                <option value="newest">Newest first</option>
                <option value="oldest">Oldest first</option>
                <option value="largest">Largest first</option>
                <option value="name">Name (A–Z)</option>
              </select>
            )}
          </div>
        </div>

        {/* Scrollable Content */}
        {activeBucket === 'duplicates' ? (
          <div className="min-h-0 flex-1 overflow-y-auto p-4 pb-24">
            <DuplicateGroups
              groups={scanResult.duplicates}
              selectedPaths={selectedPaths}
              previewedPath={activePreviewFile?.path ?? null}
              onPreviewFile={(p) => {
                clearHoverTimer();
                setPreviewedPath(p);
              }}
              onHoverFile={handleHoverPreview}
              onToggleSelect={(path) => {
                setSelectedPaths((prev) => {
                  const next = new Set(prev);
                  if (next.has(path)) next.delete(path);
                  else next.add(path);
                  return next;
                });
              }}
              onSelectPaths={(paths) => setSelectedPaths(new Set(paths))}
              onOpenFile={onOpenFile}
              onRevealFile={onRevealFile}
            />
          </div>
        ) : activeBucket === 'emptyFolders' ? (
          <div className="min-h-0 flex-1 overflow-y-auto p-4 pb-24">
            <EmptyFoldersView
              folders={scanResult.emptyFolders}
              onTrashFolders={(paths) =>
                onTrashEmptyFolders ? onTrashEmptyFolders(paths) : onTrashSelected(paths)
              }
              onRevealFolder={onRevealFile}
            />
          </div>
        ) : activeBucket === 'rules' ? (
          <div className="min-h-0 flex-1 overflow-y-auto p-4 pb-24">
            <SmartRulesPanel
              files={scanResult.files}
              rules={rules}
              onAddRule={(rule) => onAddRule?.(rule)}
              onUpdateRule={(rule) => onUpdateRule?.(rule)}
              onDeleteRule={(id) => onDeleteRule?.(id)}
              onPickFolder={onPickMoveDestination}
              onMoveFiles={(paths, destDir) =>
                withMediaReleased(paths, () => onMoveSelected(paths, destDir))
              }
              onTrashFiles={(paths) =>
                withMediaReleased(paths, () => onTrashSelected(paths))
              }
              onPreviewFile={(p) => {
                clearHoverTimer();
                setPreviewedPath(p);
              }}
            />
          </div>
        ) : filteredFiles.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
            <File className="mb-2 h-7 w-7 text-[#85858b]" strokeWidth={1.5} />
            <div className="text-sm font-medium text-[#ededed]">No files in this bucket</div>
            <div className="mt-1 text-xs text-[#85858b]">
              Pick another bucket from the left sidebar
            </div>
          </div>
        ) : (
          <div
            ref={scrollContainerRef}
            onMouseLeave={clearHoverTimer}
            className="min-h-0 flex-1 overflow-y-auto pb-24"
          >
            <div
              role="listbox"
              aria-label="Files"
              style={{
                height: `${rowVirtualizer.getTotalSize()}px`,
                width: '100%',
                position: 'relative',
              }}
            >
              {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                const file = filteredFiles[virtualRow.index];
                const checked = selectedPaths.has(file.path);
                const isPreviewed = activePreviewFile?.path === file.path;
                const isKept = keptPaths.has(file.path);
                const kind = getPreviewKind(file.extension);
                const Icon = kind === 'audio' ? FileAudio : kind === 'video' ? FileVideo : CATEGORY_ICONS[file.category];
                const isImage = kind === 'image';
                const modified = formatDate(file.modifiedMs);
                const relSub = getRelativeSubfolder(file.path, scanResult.rootPath);

                return (
                  <div
                    key={file.path}
                    data-index={virtualRow.index}
                    role="option"
                    aria-selected={checked}
                    onClick={(e) => handleRowClick(virtualRow.index, file.path, e)}
                    onDoubleClick={() => handleTriageFromFile(file)}
                    onMouseEnter={() => handleHoverPreview(file.path)}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      height: `${virtualRow.size}px`,
                      transform: `translateY(${virtualRow.start}px)`,
                    }}
                    className={`flex cursor-pointer items-center gap-3 border-b border-white/[0.05] px-4 transition-colors duration-150 ${
                      isPreviewed
                        ? 'bg-[#232325]'
                        : checked
                          ? 'bg-white/[0.04]'
                          : 'hover:bg-[#19191b]'
                    }`}
                  >
                    {isPreviewed && (
                      <span
                        aria-hidden="true"
                        className="absolute inset-y-0 left-0 w-0.5 bg-[#e5a93c]"
                      />
                    )}

                    <label
                      onClick={(e) => e.stopPropagation()}
                      className="relative flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center"
                    >
                      <input
                        type="checkbox"
                        aria-label={`Select ${file.name}`}
                        checked={checked}
                        onChange={() => handleToggleCheckbox(virtualRow.index, file.path)}
                        className="peer h-4 w-4 cursor-pointer appearance-none rounded border border-white/[0.20] bg-[#141415] transition-colors duration-150 checked:border-[#ededed] checked:bg-[#ededed] hover:border-white/[0.35]"
                      />
                      <Check
                        aria-hidden="true"
                        className="pointer-events-none absolute h-3 w-3 text-[#141415] opacity-0 peer-checked:opacity-100"
                        strokeWidth={2.5}
                      />
                    </label>

                    {isImage ? (
                      <img
                        src={toAssetUrl(file.path)}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        onError={(e) => {
                          e.currentTarget.style.display = 'none';
                        }}
                        className="h-9 w-9 shrink-0 rounded-md border border-white/[0.08] bg-[#19191b] object-cover"
                      />
                    ) : (
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-white/[0.08] bg-[#19191b] text-[#85858b]">
                        <Icon className="h-4 w-4" strokeWidth={1.5} />
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-[13.5px] font-medium text-[#ededed]">
                          {file.name}
                        </span>
                        {isKept && (
                          <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-[#4cc38a]">
                            <CheckCircle2 className="h-3 w-3" strokeWidth={1.5} />
                            Kept
                          </span>
                        )}
                      </div>
                      <div className="truncate text-xs text-[#85858b]">
                        {CATEGORY_LABELS[file.category]}
                        {relSub ? ` · ${relSub}` : ''}
                      </div>
                    </div>

                    <div className="font-mono-num w-20 shrink-0 text-right text-xs text-[#a1a1a6]">
                      {formatBytes(file.sizeBytes)}
                    </div>

                    <div title={modified} className="font-mono-num hidden w-32 shrink-0 truncate text-right text-xs text-[#85858b] md:block xl:w-40">
                      {modified}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Floating Bulk Action Bar (file buckets only) */}
        {selectedPaths.size > 0 &&
          activeBucket !== 'emptyFolders' &&
          activeBucket !== 'rules' && (
          <div
            role="toolbar"
            aria-label="Bulk actions"
            className="absolute bottom-4 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-xl border border-white/[0.12] bg-[#19191b] px-3 py-2 shadow-2xl shadow-black/80"
          >
            <span className="font-mono-num px-2 text-xs font-medium text-[#ededed]">
              {selectedPaths.size} selected
            </span>

            <div className="h-4 w-px bg-white/[0.10]" />

            <div ref={moveMenuRef} className="relative">
              <button
                type="button"
                aria-expanded={moveMenuOpen}
                aria-haspopup="menu"
                disabled={actionBusy}
                onClick={() => setMoveMenuOpen((v) => !v)}
                className="flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#232325] px-2.5 text-xs font-medium text-[#ededed] transition-colors duration-150 hover:border-white/[0.16] disabled:opacity-40"
              >
                <FolderInput className="h-3.5 w-3.5 text-[#a1a1a6]" strokeWidth={1.5} />
                Move to
              </button>

              {moveMenuOpen && (
                <div className="absolute bottom-10 left-0 w-60 rounded-xl border border-white/[0.10] bg-[#19191b] p-1.5 shadow-2xl shadow-black/70">
                  {pinnedDestinations.length > 0 && (
                    <div className="mb-1 border-b border-white/[0.08] pb-1">
                      <div className="px-2 py-1 text-[11px] font-medium text-[#85858b]">
                        Pinned folders
                      </div>
                      {pinnedDestinations.map((dest, idx) => (
                        <button
                          key={dest.id}
                          type="button"
                          onClick={() => handleMoveTo(dest.path)}
                          className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-[#ededed] hover:bg-[#232325]"
                        >
                          <kbd className="keycap shrink-0">{idx + 1}</kbd>
                          <span className="truncate">{dest.label}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => void handlePickAndMove()}
                    className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs font-medium text-[#ededed] hover:bg-[#232325]"
                  >
                    <FolderInput className="h-3.5 w-3.5 text-[#a1a1a6]" strokeWidth={1.5} />
                    Choose folder
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                onTriageSelected(Array.from(selectedPaths));
                setSelectedPaths(new Set());
              }}
              className="btn-primary flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium"
            >
              <Layers className="h-3.5 w-3.5" strokeWidth={1.5} />
              Triage these
            </button>

            <button
              type="button"
              disabled={actionBusy}
              onClick={() => {
                const list = Array.from(selectedPaths);
                if (list.length > 1 && !confirmTrashBulk) {
                  setConfirmTrashBulk(true);
                  return;
                }
                setConfirmTrashBulk(false);
                void withMediaReleased(list, () => onTrashSelected(list));
              }}
              className="flex h-8 items-center gap-1.5 rounded-lg border border-[#e5484d]/30 bg-[#e5484d]/15 px-2.5 text-xs font-medium text-[#f26d72] transition-colors duration-150 hover:bg-[#e5484d]/25 disabled:opacity-40"
            >
              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
              {confirmTrashBulk ? `Confirm trash (${selectedPaths.size})` : 'Trash selected'}
            </button>

            <button
              type="button"
              aria-label="Clear selection"
              onClick={() => setSelectedPaths(new Set())}
              className="rounded-md p-1 text-[#85858b] hover:bg-[#232325] hover:text-[#ededed]"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.5} />
            </button>
          </div>
        )}
      </div>

      {/* Right Pane: Live Click/Hover Preview & Quick Actions */}
      <aside
        aria-label="Quick preview"
        className="hidden w-[340px] shrink-0 flex-col border-l border-white/[0.08] bg-[#0f0f10] lg:flex xl:w-[400px]"
      >
        {activePreviewFile ? (
          <>
            <div className="flex min-h-0 flex-1 flex-col">
              <PreviewCanvas
                key={activePreviewFile.path}
                file={activePreviewFile}
                compact
                releasingMedia={releasingMedia}
                onOpenFile={onOpenFile}
                onRevealFile={onRevealFile}
              />
            </div>

            <div className="shrink-0 space-y-3 border-t border-white/[0.08] bg-[#0f0f10] p-4">
              <div className="min-w-0">
                <div className="truncate text-sm font-medium text-[#ededed]">
                  {activePreviewFile.name}
                </div>
                <div className="font-mono-num mt-0.5 text-xs text-[#85858b]">
                  {formatBytes(activePreviewFile.sizeBytes)} ·{' '}
                  {formatDate(activePreviewFile.modifiedMs)}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onOpenFile(activePreviewFile.path)}
                  className="flex h-8 items-center justify-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#19191b] text-xs font-medium text-[#ededed] transition-colors duration-150 hover:border-white/[0.14] hover:bg-[#232325]"
                >
                  <ExternalLink className="h-3.5 w-3.5 text-[#85858b]" strokeWidth={1.5} />
                  Open
                </button>
                <button
                  type="button"
                  onClick={() => onRevealFile(activePreviewFile.path)}
                  className="flex h-8 items-center justify-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#19191b] text-xs font-medium text-[#ededed] transition-colors duration-150 hover:border-white/[0.14] hover:bg-[#232325]"
                >
                  <FolderSearch className="h-3.5 w-3.5 text-[#85858b]" strokeWidth={1.5} />
                  Explorer
                </button>
              </div>

              {pinnedDestinations.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {pinnedDestinations.slice(0, 6).map((dest) => (
                    <button
                      key={dest.id}
                      type="button"
                      disabled={releasingMedia || actionBusy}
                      onClick={() => void handleSingleFileMove(activePreviewFile, dest.path)}
                      className="flex h-7 max-w-full items-center gap-1.5 rounded-md border border-white/[0.08] bg-[#19191b] px-2 text-xs text-[#ededed] transition-colors duration-150 hover:border-white/[0.14] hover:bg-[#232325] disabled:opacity-40"
                    >
                      <FolderInput className="h-3 w-3 shrink-0 text-[#94949b]" strokeWidth={1.5} />
                      <span className="truncate">{dest.label}</span>
                    </button>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2 pt-0.5">
                <button
                  type="button"
                  disabled={releasingMedia || actionBusy}
                  onClick={() => void handleSingleFileTrash(activePreviewFile)}
                  className="flex h-8 items-center justify-center gap-1.5 rounded-lg border border-[#e5484d]/25 bg-[#e5484d]/10 text-xs font-medium text-[#f26d72] transition-colors duration-150 hover:bg-[#e5484d]/20 disabled:opacity-40"
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                  Trash
                </button>
                <button
                  type="button"
                  onClick={() => handleTriageFromFile(activePreviewFile)}
                  className="btn-primary flex h-8 items-center justify-center gap-1.5 rounded-lg text-xs font-medium"
                >
                  <Layers className="h-3.5 w-3.5" strokeWidth={1.5} />
                  Triage
                </button>
              </div>
            </div>
          </>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
            <Eye className="h-6 w-6 text-[#85858b]" strokeWidth={1.5} />
            <div className="text-xs font-medium text-[#a1a1a6]">Select or hover a file</div>
            <div className="text-[11px] text-[#85858b]">Preview appears here instantly</div>
          </div>
        )}
      </aside>
    </div>
  );
}
