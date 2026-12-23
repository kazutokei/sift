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
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => setTimeout(resolve, 40));
    } else {
      setTimeout(resolve, 40);
    }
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
  const [actionBusy, setActionBusy] = useState(false);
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
      if (!currentFile || releasingMedia || actionBusy) return;
      const dest = pinnedDestinations[slotIndex];
      if (!dest) return;

      setActionBusy(true);
      if (isMediaExtension(currentFile.extension)) {
        setReleasingMedia(true);
        await waitForMediaUnmount();
      }
      try {
        await onMove(currentFile.path, dest.path);
      } finally {
        setReleasingMedia(false);
        setActionBusy(false);
      }
    },
    [currentFile, pinnedDestinations, releasingMedia, actionBusy, onMove],
  );

  const handleTrash = useCallback(async () => {
    if (!currentFile || releasingMedia || actionBusy) return;

    setActionBusy(true);
    if (isMediaExtension(currentFile.extension)) {
      setReleasingMedia(true);
      await waitForMediaUnmount();
    }
    try {
      await onTrash(currentFile.path);
    } finally {
      setReleasingMedia(false);
      setActionBusy(false);
    }
  }, [currentFile, releasingMedia, actionBusy, onTrash]);

  const handleKeep = useCallback(() => {
    if (!currentFile || releasingMedia || actionBusy) return;
    onKeep(currentFile.path);
  }, [currentFile, releasingMedia, actionBusy, onKeep]);

  const handleSkip = useCallback(() => {
    if (!currentFile || releasingMedia || actionBusy) return;
    onSkip(currentFile.path);
  }, [currentFile, releasingMedia, actionBusy, onSkip]);

  const handleCommitRename = useCallback(
    async (newName: string) => {
      if (!currentFile || releasingMedia || actionBusy) return;
      if (!newName) {
        setRenameError('Filename cannot be empty.');
        return;
      }
      setActionBusy(true);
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
        setActionBusy(false);
      }
    },
    [currentFile, releasingMedia, actionBusy, onRename],
  );

  useTriageShortcuts({
    enabled: currentFile !== null && !releasingMedia && !actionBusy,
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
        <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-white/[0.08] bg-[#19191b] text-[#4cc38a]">
          <CheckCircle2 className="h-6 w-6" strokeWidth={1.5} />
        </div>
        <h2 className="text-lg font-medium text-[#ededed]">Queue clear</h2>
        <p className="max-w-sm text-xs text-[#85858b]">
          Every file in this triage queue has been sorted, kept, or sent to the Recycle Bin.
        </p>
        <button
          type="button"
          onClick={onBackToSweep}
          className="btn-primary mt-2 flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-medium"
        >
          <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.5} />
          Back to Quick Sweep
        </button>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden bg-[#141415] p-4">
      {/* Sub-header navigation */}
      <div className="flex shrink-0 items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBackToSweep}
            className="flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#19191b] px-2.5 text-xs font-medium text-[#ededed] transition-colors duration-150 hover:border-white/[0.14] hover:bg-[#232325]"
          >
            <ArrowLeft className="h-3.5 w-3.5 text-[#a1a1a6]" strokeWidth={1.5} />
            Quick Sweep
          </button>
          <span className="font-mono-num text-xs text-[#85858b]">
            {clampedIndex + 1} / {effectiveQueue.length}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            aria-label="Previous file"
            disabled={effectiveQueue.length <= 1}
            onClick={onPrev}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.08] bg-[#19191b] text-[#a1a1a6] transition-colors duration-150 hover:border-white/[0.14] hover:text-[#ededed] disabled:opacity-35"
          >
            <ChevronLeft className="h-4 w-4" strokeWidth={1.5} />
          </button>
          <button
            type="button"
            aria-label="Next file"
            disabled={effectiveQueue.length <= 1}
            onClick={onNext}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.08] bg-[#19191b] text-[#a1a1a6] transition-colors duration-150 hover:border-white/[0.14] hover:text-[#ededed] disabled:opacity-35"
          >
            <ChevronRight className="h-4 w-4" strokeWidth={1.5} />
          </button>
        </div>
      </div>

      {/* Main Split: ~68% PreviewCanvas / ~32% InspectorRail */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-hidden lg:grid-cols-[minmax(0,68%)_minmax(0,32%)]">
        <PreviewCanvas
          key={currentFile.path}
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
          disabled={releasingMedia || actionBusy}
        />
      </div>
    </div>
  );
}
