import { useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  Archive,
  CheckCircle2,
  Copy,
  ExternalLink,
  File,
  FileText,
  FolderInput,
  FolderSearch,
  HardDrive,
  Image as ImageIcon,
  Layers,
  Loader2,
  Package,
  Trash2,
  X,
} from 'lucide-react';
import {
  BUCKET_LABELS,
  CATEGORY_LABELS,
  formatBytes,
  formatDate,
  getParentDir,
} from '../lib/format';
import type {
  BucketFilter,
  FileCategory,
  PinnedDestination,
  ScanProgress,
  ScanResult,
  ScannedFile,
  SortKey,
} from '../types/sift';
import { DuplicateGroups } from './DuplicateGroups';

interface QuickSweepProps {
  scanResult: ScanResult | null;
  activeBucket: BucketFilter;
  onBucketChange: (bucket: BucketFilter) => void;
  keptPaths: Set<string>;
  isScanning: boolean;
  scanProgress: ScanProgress | null;
  onCancelScan: () => void;
  onMoveSelected: (paths: string[], destDir: string) => void;
  onTrashSelected: (paths: string[]) => void;
  onTriageSelected: (paths: string[]) => void;
  onOpenFile: (path: string) => void;
  onRevealFile: (path: string) => void;
  pinnedDestinations: PinnedDestination[];
  onPickMoveDestination: () => Promise<string | null> | string | null | void;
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
  const summary = scanResult.bucketSummaries.find((s) => s.category === bucket);
  return {
    count: summary?.count ?? 0,
    bytes: summary?.totalBytes ?? 0,
  };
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
  onTriageSelected,
  onOpenFile,
  onRevealFile,
  pinnedDestinations,
  onPickMoveDestination,
}: QuickSweepProps) {
  const [sortKey, setSortKey] = useState<SortKey>('newest');
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const [anchorIndex, setAnchorIndex] = useState<number | null>(null);
  const [moveMenuOpen, setMoveMenuOpen] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const moveMenuRef = useRef<HTMLDivElement>(null);

  // Drop selections for files that disappeared after move/trash/rescan.
  useEffect(() => {
    if (!scanResult) {
      setSelectedPaths(new Set());
      setAnchorIndex(null);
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
  }, [scanResult]);

  useEffect(() => {
    if (!moveMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (moveMenuRef.current && !moveMenuRef.current.contains(e.target as Node)) {
        setMoveMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [moveMenuOpen]);

  const filteredFiles = useMemo(() => {
    if (!scanResult || activeBucket === 'duplicates') return [];
    const base =
      activeBucket === 'all'
        ? scanResult.files
        : activeBucket === 'large'
          ? scanResult.files.filter((f) => f.isLarge)
          : scanResult.files.filter((f) => f.category === activeBucket);
    return sortFiles(base, sortKey);
  }, [scanResult, activeBucket, sortKey]);

  const rowVirtualizer = useVirtualizer({
    count: filteredFiles.length,
    getScrollElement: () => scrollContainerRef.current,
    estimateSize: () => 52,
    overscan: 10,
    initialRect: { width: 1024, height: 800 },
  });

  const handleRowClick = (
    index: number,
    path: string,
    event: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean },
  ) => {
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

    setSelectedPaths(new Set([path]));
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

  const handleMoveTo = (destDir: string) => {
    setMoveMenuOpen(false);
    const list = Array.from(selectedPaths);
    if (list.length > 0) {
      onMoveSelected(list, destDir);
      setSelectedPaths(new Set());
    }
  };

  const handlePickAndMove = async () => {
    setMoveMenuOpen(false);
    const picked = await onPickMoveDestination();
    if (typeof picked === 'string' && picked.trim().length > 0) {
      const list = Array.from(selectedPaths);
      if (list.length > 0) {
        onMoveSelected(list, picked);
        setSelectedPaths(new Set());
      }
    }
  };

  const bucketCards: Array<{
    key: BucketFilter;
    label: string;
    icon: typeof File;
    accent: string;
    subtitle: string;
  }> = [
    {
      key: 'duplicates',
      label: 'Exact Duplicates',
      icon: Copy,
      accent: 'text-rose-400',
      subtitle: 'reclaimable',
    },
    {
      key: 'installers',
      label: 'Installers',
      icon: Package,
      accent: 'text-amber-400',
      subtitle: 'total',
    },
    {
      key: 'archives',
      label: 'Archives',
      icon: Archive,
      accent: 'text-sky-400',
      subtitle: 'total',
    },
    {
      key: 'large',
      label: 'Large Files',
      icon: HardDrive,
      accent: 'text-orange-400',
      subtitle: 'total',
    },
    {
      key: 'mediaAssets',
      label: 'Media & Assets',
      icon: ImageIcon,
      accent: 'text-violet-400',
      subtitle: 'total',
    },
    {
      key: 'documents',
      label: 'Documents',
      icon: FileText,
      accent: 'text-emerald-400',
      subtitle: 'total',
    },
    {
      key: 'other',
      label: 'Other',
      icon: File,
      accent: 'text-zinc-400',
      subtitle: 'total',
    },
  ];

  const selectedArray = Array.from(selectedPaths);

  if (isScanning && !scanResult) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
        <Loader2 className="h-7 w-7 animate-spin text-indigo-400" />
        <div className="text-sm font-medium text-zinc-200">
          {scanProgress?.stage === 'sizing' ||
          scanProgress?.stage === 'partial_hash' ||
          scanProgress?.stage === 'full_hash'
            ? 'Checking duplicates...'
            : 'Scanning folder...'}
        </div>
        {scanProgress && scanProgress.current > 0 && (
          <div className="text-xs text-zinc-500 tabular-nums">
            {scanProgress.total > 0
              ? `${scanProgress.current} / ${scanProgress.total}`
              : `${scanProgress.current} files found`}
          </div>
        )}
        <button
          type="button"
          onClick={onCancelScan}
          className="mt-1 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
        >
          Cancel
        </button>
      </div>
    );
  }

  if (!scanResult) return null;

  return (
    <div className="relative flex min-h-0 flex-1 flex-col gap-4 overflow-hidden p-4">
      {/* Inline scan banner when rescanning */}
      {isScanning && (
        <div className="flex shrink-0 items-center justify-between rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-3 py-2 text-xs text-indigo-200">
          <div className="flex items-center gap-2">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            <span>
              {scanProgress?.stage === 'sizing' ||
              scanProgress?.stage === 'partial_hash' ||
              scanProgress?.stage === 'full_hash'
                ? 'Checking duplicates...'
                : 'Rescanning folder...'}
            </span>
            {scanProgress && scanProgress.current > 0 && (
              <span className="text-indigo-300/80 tabular-nums">
                ({scanProgress.total > 0
                  ? `${scanProgress.current}/${scanProgress.total}`
                  : scanProgress.current})
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onCancelScan}
            className="font-medium text-indigo-300 hover:text-indigo-100"
          >
            Cancel
          </button>
        </div>
      )}

      {/* Bucket Summary Cards */}
      <div className="grid shrink-0 grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
        {bucketCards.map((card) => {
          const Icon = card.icon;
          const { count, bytes } = getBucketCountAndBytes(scanResult, card.key);
          const isActive = activeBucket === card.key;
          const unitLabel =
            card.key === 'duplicates' ? (count === 1 ? 'group' : 'groups') : count === 1 ? 'file' : 'files';

          return (
            <button
              key={card.key}
              type="button"
              onClick={() => {
                onBucketChange(isActive ? 'all' : card.key);
                setSelectedPaths(new Set());
                setAnchorIndex(null);
              }}
              className={`flex flex-col rounded-xl border p-3 text-left transition-colors ${
                isActive
                  ? 'border-indigo-500/70 bg-indigo-500/10'
                  : 'border-zinc-800/90 bg-zinc-900/60 hover:border-zinc-700 hover:bg-zinc-900'
              }`}
            >
              <div className="flex items-center justify-between">
                <Icon className={`h-4 w-4 ${card.accent}`} />
                <span className="text-[11px] text-zinc-500 tabular-nums">
                  {count} {unitLabel}
                </span>
              </div>
              <div className="mt-2 truncate text-xs font-medium text-zinc-200">{card.label}</div>
              <div className="mt-0.5 text-[11px] text-zinc-500 tabular-nums">
                {formatBytes(bytes)} {card.subtitle}
              </div>
            </button>
          );
        })}
      </div>

      {/* Toolbar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold text-zinc-100">
            {BUCKET_LABELS[activeBucket]}
          </h2>
          {activeBucket !== 'all' && (
            <button
              type="button"
              onClick={() => onBucketChange('all')}
              className="rounded-md border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-[11px] text-zinc-400 hover:text-zinc-200"
            >
              Show all
            </button>
          )}
          {activeBucket !== 'duplicates' && filteredFiles.length > 0 && (
            <button
              type="button"
              onClick={toggleSelectAll}
              className="ml-1 text-xs font-medium text-indigo-400 hover:text-indigo-300"
            >
              {allVisibleSelected ? 'Clear selection' : `Select all (${filteredFiles.length})`}
            </button>
          )}
        </div>

        {activeBucket !== 'duplicates' && (
          <div className="flex items-center gap-2">
            <label htmlFor="sift-sort" className="text-xs text-zinc-500">
              Sort
            </label>
            <select
              id="sift-sort"
              value={sortKey}
              onChange={(e) => setSortKey(e.target.value as SortKey)}
              className="h-8 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 text-xs text-zinc-200 outline-none focus:border-indigo-500"
            >
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="largest">Largest first</option>
              <option value="name">Name (A–Z)</option>
            </select>
          </div>
        )}
      </div>

      {/* Content */}
      {activeBucket === 'duplicates' ? (
        <div className="min-h-0 flex-1 overflow-y-auto pb-20">
          <DuplicateGroups
            groups={scanResult.duplicates}
            selectedPaths={selectedPaths}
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
      ) : filteredFiles.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-zinc-800/80 bg-zinc-900/40 px-6 py-16 text-center">
          <CheckCircle2 className="mb-3 h-8 w-8 text-emerald-500/70" />
          <h3 className="text-sm font-medium text-zinc-200">Nothing here</h3>
          <p className="mt-1 text-xs text-zinc-500">
            No files match this filter in the active folder.
          </p>
        </div>
      ) : (
        <div
          ref={scrollContainerRef}
          className="min-h-0 flex-1 overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-900/40 pb-20"
        >
          <div
            style={{
              height: `${rowVirtualizer.getTotalSize()}px`,
              width: '100%',
              position: 'relative',
            }}
          >
            {rowVirtualizer.getVirtualItems().map((virtualRow) => {
              const file = filteredFiles[virtualRow.index];
              const isSelected = selectedPaths.has(file.path);
              const isKept = keptPaths.has(file.path);
              const Icon = CATEGORY_ICONS[file.category];

              return (
                <div
                  key={file.path}
                  data-index={virtualRow.index}
                  onClick={(e) => handleRowClick(virtualRow.index, file.path, e)}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    height: `${virtualRow.size}px`,
                    transform: `translateY(${virtualRow.start}px)`,
                  }}
                  className={`flex cursor-pointer select-none items-center gap-3 border-b border-zinc-800/60 px-3 transition-colors ${
                    isSelected
                      ? 'bg-indigo-500/15'
                      : 'hover:bg-zinc-800/40'
                  }`}
                >
                  <input
                    type="checkbox"
                    aria-label={`Select ${file.name}`}
                    checked={isSelected}
                    onClick={(e) => e.stopPropagation()}
                    onChange={() => handleToggleCheckbox(virtualRow.index, file.path)}
                    className="h-4 w-4 shrink-0 rounded border-zinc-600 bg-zinc-950 accent-indigo-500"
                  />

                  <Icon className="h-4 w-4 shrink-0 text-zinc-500" />

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium text-zinc-100">
                        {file.name}
                      </span>
                      {isKept && (
                        <span className="shrink-0 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                          Kept
                        </span>
                      )}
                      {file.isLarge && (
                        <span className="shrink-0 rounded bg-orange-500/15 px-1.5 py-0.5 text-[10px] font-medium text-orange-300">
                          Large
                        </span>
                      )}
                    </div>
                    <div className="truncate text-[11px] text-zinc-500">
                      {CATEGORY_LABELS[file.category]} · {getParentDir(file.path)}
                    </div>
                  </div>

                  <div className="hidden w-20 shrink-0 text-right text-xs text-zinc-300 tabular-nums sm:block">
                    {formatBytes(file.sizeBytes)}
                  </div>

                  <div className="hidden w-32 shrink-0 text-right text-xs text-zinc-500 tabular-nums md:block">
                    {formatDate(file.modifiedMs)}
                  </div>

                  <div
                    className="flex shrink-0 items-center gap-0.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => onOpenFile(file.path)}
                      aria-label={`Open ${file.name}`}
                      title="Open file"
                      className="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onRevealFile(file.path)}
                      aria-label={`Reveal ${file.name} in Explorer`}
                      title="Reveal in Explorer"
                      className="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
                    >
                      <FolderSearch className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Floating Bulk Action Bar */}
      {selectedPaths.size > 0 && (
        <div className="absolute bottom-6 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-2xl border border-zinc-700 bg-zinc-900/95 px-4 py-2.5 shadow-2xl shadow-black/70 backdrop-blur">
          <span className="mr-1 text-xs font-semibold text-zinc-100 tabular-nums">
            {selectedPaths.size} selected
          </span>

          <div className="h-4 w-px bg-zinc-700" />

          <div ref={moveMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setMoveMenuOpen((v) => !v)}
              className="flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-100 transition-colors hover:bg-zinc-700"
            >
              <FolderInput className="h-3.5 w-3.5 text-indigo-400" />
              Move to...
            </button>

            {moveMenuOpen && (
              <div className="absolute bottom-10 left-0 z-50 w-56 rounded-xl border border-zinc-700 bg-zinc-900 p-1.5 shadow-2xl shadow-black/70">
                {pinnedDestinations.map((dest, idx) => (
                  <button
                    key={dest.id}
                    type="button"
                    onClick={() => handleMoveTo(dest.path)}
                    className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800"
                  >
                    <span className="truncate font-medium">{dest.label}</span>
                    <kbd className="ml-2 rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-400">
                      {idx + 1}
                    </kbd>
                  </button>
                ))}
                {pinnedDestinations.length > 0 && (
                  <div className="my-1 border-t border-zinc-800" />
                )}
                <button
                  type="button"
                  onClick={() => void handlePickAndMove()}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-indigo-300 hover:bg-indigo-500/15"
                >
                  <FolderInput className="h-3.5 w-3.5" />
                  Choose folder...
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              onTrashSelected(selectedArray);
              setSelectedPaths(new Set());
            }}
            className="flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-300 transition-colors hover:bg-rose-500/25"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Trash Selected
          </button>

          <button
            type="button"
            onClick={() => {
              onTriageSelected(selectedArray);
              setSelectedPaths(new Set());
            }}
            className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-indigo-500"
          >
            <Layers className="h-3.5 w-3.5" />
            Triage These
          </button>

          <button
            type="button"
            onClick={() => setSelectedPaths(new Set())}
            aria-label="Clear selection"
            className="ml-1 rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
