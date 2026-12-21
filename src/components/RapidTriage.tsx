import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, CheckCircle2, ChevronLeft, ChevronRight } from 'lucide-react';
import { useTriageShortcuts } from '../hooks/useTriageShortcuts';
import type { PinnedDestination, ScannedFile } from '../types/sift';
import { InspectorRail } from './InspectorRail';
import { isMediaExtension, PreviewCanvas, type MediaMetadata } from './PreviewCanvas';

export interface RapidTriageProps {
  files: ScannedFile[];
  queue: string[];
  currentIndex: number;
  keptPaths: Set<string>;
  pinnedDestinations: PinnedDestination[];
  onKeep: (path: string) => void;
  onSkip: (path: string) => void;
  onPrev: () => void;
  onNext: () => void;
  onMove: (path: string, destDir: string) => Promise<unknown> | unknown;
  onTrash: (path: string) => Promise<unknown> | unknown;
  onRename: (path: string, newName: string) => Promise<{ ok: boolean; error?: string }>;
  onAddDestination: () => void;
  onRemoveDestination: (id: string) => void;
  onReorderDestinations: (ordered: PinnedDestination[]) => void;
  onOpenFile: (path: string) => void;
  onRevealFile: (path: string) => void;
  onBackToSweep: () => void;
}

function waitForMediaUnmount(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

export function RapidTriage({
  files,
  queue,
  currentIndex,
  pinnedDestinations,
  onKeep,
  onSkip,
  onPrev,
  onNext,
  onMove,
  onTrash,
  onRename,
  onAddDestination,
  onRemoveDestination,
  onReorderDestinations,
  onOpenFile,
  onRevealFile,
  onBackToSweep,
}: RapidTriageProps) {
  const [releasingMedia, setReleasingMedia] = useState(false);
  const [isRenaming, setIsRenaming] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);
  const [mediaMetadata, setMediaMetadata] = useState<MediaMetadata | null>(null);

  const fileMap = useMemo(() => {
    const map = new Map<string, ScannedFile>();
    for (const f of files) {
      map.set(f.path, f);
    }
    return map;
  }, [files]);

  const effectiveQueue = useMemo(
    () => queue.filter((p) => fileMap.has(p)),
    [queue, fileMap],
  );

  const clampedIndex =
    effectiveQueue.length === 0
      ? 0
      : Math.min(Math.max(currentIndex, 0), effectiveQueue.length - 1);

  const currentFile =
    effectiveQueue.length > 0 ? fileMap.get(effectiveQueue[clampedIndex]) ?? null : null;

  useEffect(() => {
    setIsRenaming(false);
    setRenameError(null);
    setMediaMetadata(null);
  }, [currentFile?.path]);

  const handleMoveToSlot = useCallback(
    async (slotIndex: number) => {
      if (!currentFile || releasingMedia) return;
      const dest = pinnedDestinations[slotIndex];
      if (!dest) return;

      if (isMediaExtension(currentFile.extension)) {
        setReleasingMedia(true);
        await waitForMediaUnmount();
      }
      try {
        await onMove(currentFile.path, dest.path);
      } finally {
        setReleasingMedia(false);
      }
    },
    [currentFile, pinnedDestinations, releasingMedia, onMove],
  );

  const handleTrash = useCallback(async () => {
    if (!currentFile || releasingMedia) return;

    if (isMediaExtension(currentFile.extension)) {
      setReleasingMedia(true);
      await waitForMediaUnmount();
    }
    try {
      await onTrash(currentFile.path);
    } finally {
      setReleasingMedia(false);
    }
  }, [currentFile, releasingMedia, onTrash]);

  const handleKeep = useCallback(() => {
    if (!currentFile || releasingMedia) return;
    onKeep(currentFile.path);
  }, [currentFile, releasingMedia, onKeep]);

  const handleSkip = useCallback(() => {
    if (!currentFile || releasingMedia) return;
    onSkip(currentFile.path);
  }, [currentFile, releasingMedia, onSkip]);

  const handleCommitRename = useCallback(
    async (newName: string) => {
      if (!currentFile || releasingMedia) return;
      if (!newName) {
        setRenameError('Filename cannot be empty.');
        return;
      }
      if (isMediaExtension(currentFile.extension)) {
        setReleasingMedia(true);
        await waitForMediaUnmount();
      }
      try {
        const outcome = await onRename(currentFile.path, newName);
        if (outcome.ok) {
          setIsRenaming(false);
          setRenameError(null);
        } else {
          setRenameError(outcome.error ?? 'Failed to rename file.');
        }
      } finally {
        setReleasingMedia(false);
      }
    },
    [currentFile, releasingMedia, onRename],
  );

  useTriageShortcuts({
    enabled: currentFile !== null && !releasingMedia,
    onMoveToSlot: (slotIndex) => void handleMoveToSlot(slotIndex),
    onKeep: handleKeep,
    onSkip: handleSkip,
    onStartRename: () => setIsRenaming(true),
    onTrash: () => void handleTrash(),
    onPrev,
    onNext,
  });

  if (!currentFile) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400">
          <CheckCircle2 className="h-7 w-7" />
        </div>
        <h2 className="text-lg font-semibold text-zinc-100">Queue clear</h2>
        <p className="max-w-sm text-xs text-zinc-400">
          Every file in this triage queue has been sorted, kept, or sent to the Recycle Bin.
        </p>
        <button
          type="button"
          onClick={onBackToSweep}
          className="mt-2 flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-500"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Quick Sweep
        </button>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden p-4">
      {/* Sub-header navigation */}
      <div className="flex shrink-0 items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onBackToSweep}
            className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-300 hover:border-zinc-700 hover:text-zinc-100"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Quick Sweep
          </button>
          <span className="text-xs text-zinc-400 tabular-nums">
            {clampedIndex + 1} / {effectiveQueue.length}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            aria-label="Previous file"
            disabled={effectiveQueue.length <= 1}
            onClick={onPrev}
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700 hover:text-zinc-100 disabled:opacity-40"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label="Next file"
            disabled={effectiveQueue.length <= 1}
            onClick={onNext}
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700 hover:text-zinc-100 disabled:opacity-40"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Main Split: ~68% PreviewCanvas / ~32% InspectorRail */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-hidden lg:grid-cols-[minmax(0,68%)_minmax(0,32%)]">
        <PreviewCanvas
          file={currentFile}
          releasingMedia={releasingMedia}
          onMediaMetadata={setMediaMetadata}
          onOpenFile={onOpenFile}
          onRevealFile={onRevealFile}
        />

        <InspectorRail
          file={currentFile}
          mediaMetadata={mediaMetadata}
          pinnedDestinations={pinnedDestinations}
          isRenaming={isRenaming}
          renameError={renameError}
          onStartRename={() => setIsRenaming(true)}
          onCancelRename={() => {
            setIsRenaming(false);
            setRenameError(null);
          }}
          onCommitRename={handleCommitRename}
          onMoveToSlot={(idx) => void handleMoveToSlot(idx)}
          onAddDestination={onAddDestination}
          onRemoveDestination={onRemoveDestination}
          onReorderDestinations={onReorderDestinations}
          onKeep={handleKeep}
          onSkip={handleSkip}
          onTrash={() => void handleTrash()}
          onOpenFile={onOpenFile}
          onRevealFile={onRevealFile}
          disabled={releasingMedia}
        />
      </div>
    </div>
  );
}
