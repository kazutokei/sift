import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ExternalLink,
  FolderInput,
  FolderSearch,
  Pencil,
  Plus,
  SkipForward,
  Trash2,
  X,
} from 'lucide-react';
import { CATEGORY_LABELS, formatBytes, formatDate } from '../lib/format';
import type { PinnedDestination, ScannedFile } from '../types/sift';
import type { MediaMetadata } from './PreviewCanvas';

export interface InspectorRailProps {
  file: ScannedFile;
  mediaMetadata: MediaMetadata | null;
  pinnedDestinations: PinnedDestination[];
  isRenaming: boolean;
  renameError: string | null;
  onStartRename: () => void;
  onCancelRename: () => void;
  onCommitRename: (newName: string) => Promise<void> | void;
  onMoveToSlot: (slotIndex: number) => void;
  onAddDestination: () => void;
  onRemoveDestination: (id: string) => void;
  onReorderDestinations: (ordered: PinnedDestination[]) => void;
  onKeep: () => void;
  onSkip: () => void;
  onTrash: () => void;
  onOpenFile: (path: string) => void;
  onRevealFile: (path: string) => void;
  disabled?: boolean;
}

function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function InspectorRail({
  file,
  mediaMetadata,
  pinnedDestinations,
  isRenaming,
  renameError,
  onStartRename,
  onCancelRename,
  onCommitRename,
  onMoveToSlot,
  onAddDestination,
  onRemoveDestination,
  onReorderDestinations,
  onKeep,
  onSkip,
  onTrash,
  onOpenFile,
  onRevealFile,
  disabled = false,
}: InspectorRailProps) {
  const [draftName, setDraftName] = useState(file.name);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDraftName(file.name);
  }, [file.path, file.name, isRenaming]);

  useEffect(() => {
    if (isRenaming && inputRef.current) {
      inputRef.current.focus();
      const dotIdx = file.name.lastIndexOf('.');
      if (dotIdx > 0) {
        inputRef.current.setSelectionRange(0, dotIdx);
      } else {
        inputRef.current.select();
      }
    }
  }, [isRenaming, file.name]);

  const movePin = (index: number, delta: -1 | 1) => {
    const nextIndex = index + delta;
    if (nextIndex < 0 || nextIndex >= pinnedDestinations.length) return;
    const copy = [...pinnedDestinations];
    const [item] = copy.splice(index, 1);
    copy.splice(nextIndex, 0, item);
    onReorderDestinations(copy);
  };

  const handleRenameSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void onCommitRename(draftName.trim());
  };

  const hasDimensions =
    typeof mediaMetadata?.width === 'number' && typeof mediaMetadata?.height === 'number';
  const hasDuration = typeof mediaMetadata?.durationSec === 'number';

  return (
    <aside className="flex min-h-0 flex-col gap-4 overflow-y-auto rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4">
      {/* File Name / Inline Rename */}
      <div className="space-y-2">
        {isRenaming ? (
          <form onSubmit={handleRenameSubmit} className="space-y-1.5">
            <label htmlFor="sift-rename-input" className="text-[11px] font-medium text-zinc-400">
              Rename file
            </label>
            <input
              ref={inputRef}
              id="sift-rename-input"
              type="text"
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  onCancelRename();
                }
              }}
              className="w-full rounded-lg border border-indigo-500 bg-zinc-950 px-2.5 py-1.5 text-sm text-zinc-100 outline-none"
            />
            {renameError && (
              <p role="alert" className="text-xs text-rose-400">
                {renameError}
              </p>
            )}
            <div className="flex items-center gap-1.5">
              <button
                type="submit"
                className="flex items-center gap-1 rounded-md bg-indigo-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-indigo-500"
              >
                <Check className="h-3 w-3" />
                Save
              </button>
              <button
                type="button"
                onClick={onCancelRename}
                className="flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-xs text-zinc-300 hover:bg-zinc-700"
              >
                <X className="h-3 w-3" />
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <div className="flex items-start justify-between gap-2">
            <h2 className="min-w-0 break-words text-base font-semibold leading-snug text-zinc-100">
              {file.name}
            </h2>
            <button
              type="button"
              onClick={onStartRename}
              disabled={disabled}
              title="Rename file (R)"
              className="flex shrink-0 items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1 text-xs font-medium text-zinc-300 hover:border-zinc-700 hover:text-zinc-100 disabled:opacity-40"
            >
              <Pencil className="h-3 w-3" />
              <kbd className="text-[10px] text-zinc-500">R</kbd>
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-medium text-zinc-300">
            {CATEGORY_LABELS[file.category]}
          </span>
          {file.extension && (
            <span className="rounded bg-zinc-800/80 px-1.5 py-0.5 font-mono text-zinc-400">
              .{file.extension.toLowerCase()}
            </span>
          )}
          {file.isLarge && (
            <span className="rounded bg-orange-500/15 px-1.5 py-0.5 font-medium text-orange-300">
              Large
            </span>
          )}
        </div>
      </div>

      {/* Quick File Actions */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => onOpenFile(file.path)}
          className="flex items-center justify-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:border-zinc-700 hover:bg-zinc-800"
        >
          <ExternalLink className="h-3.5 w-3.5 text-zinc-400" />
          Open File
        </button>
        <button
          type="button"
          onClick={() => onRevealFile(file.path)}
          className="flex items-center justify-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:border-zinc-700 hover:bg-zinc-800"
        >
          <FolderSearch className="h-3.5 w-3.5 text-zinc-400" />
          Explorer
        </button>
      </div>

      {/* Metadata */}
      <dl className="grid grid-cols-2 gap-2.5 rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3 text-xs">
        <div>
          <dt className="text-zinc-500">Size</dt>
          <dd className="mt-0.5 font-medium text-zinc-200 tabular-nums">
            {formatBytes(file.sizeBytes)}
          </dd>
        </div>
        {hasDimensions && (
          <div>
            <dt className="text-zinc-500">Dimensions</dt>
            <dd className="mt-0.5 font-medium text-zinc-200 tabular-nums">
              {mediaMetadata.width} × {mediaMetadata.height}
            </dd>
          </div>
        )}
        {hasDuration && (
          <div>
            <dt className="text-zinc-500">Duration</dt>
            <dd className="mt-0.5 font-medium text-zinc-200 tabular-nums">
              {formatDuration(mediaMetadata.durationSec ?? 0)}
            </dd>
          </div>
        )}
        <div>
          <dt className="text-zinc-500">Modified</dt>
          <dd className="mt-0.5 font-medium text-zinc-200 tabular-nums">
            {formatDate(file.modifiedMs)}
          </dd>
        </div>
        <div>
          <dt className="text-zinc-500">Created</dt>
          <dd className="mt-0.5 font-medium text-zinc-200 tabular-nums">
            {formatDate(file.createdMs)}
          </dd>
        </div>
        <div className="col-span-2">
          <dt className="text-zinc-500">Path</dt>
          <dd className="mt-0.5 break-all font-mono text-[11px] text-zinc-400">{file.path}</dd>
        </div>
      </dl>

      {/* Pinned Destinations (1-9) */}
      <div className="flex flex-1 flex-col gap-2">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold text-zinc-300">
            Pinned Destinations
          </h3>
          {pinnedDestinations.length < 9 && (
            <button
              type="button"
              onClick={onAddDestination}
              className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-indigo-400 hover:bg-indigo-500/10 hover:text-indigo-300"
            >
              <Plus className="h-3 w-3" />
              Add Destination
            </button>
          )}
        </div>

        {pinnedDestinations.length === 0 ? (
          <div className="rounded-xl border border-dashed border-zinc-800 bg-zinc-950/40 p-3 text-center text-xs text-zinc-500">
            Pin up to 9 folders to move files with keys 1–9.
          </div>
        ) : (
          <div className="space-y-1.5">
            {pinnedDestinations.map((dest, idx) => (
              <div
                key={dest.id}
                className="flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950/70 p-1"
              >
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onMoveToSlot(idx)}
                  className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-zinc-800 disabled:opacity-40"
                >
                  <kbd className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-zinc-800 text-[10px] font-semibold text-zinc-300 tabular-nums">
                    {idx + 1}
                  </kbd>
                  <FolderInput className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-medium text-zinc-100">
                      {dest.label}
                    </div>
                    <div className="truncate text-[10px] text-zinc-500">{dest.path}</div>
                  </div>
                </button>
                <div className="flex shrink-0 items-center">
                  <button
                    type="button"
                    aria-label={`Move ${dest.label} up`}
                    disabled={idx === 0}
                    onClick={() => movePin(idx, -1)}
                    className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200 disabled:opacity-30"
                  >
                    <ArrowUp className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Move ${dest.label} down`}
                    disabled={idx === pinnedDestinations.length - 1}
                    onClick={() => movePin(idx, 1)}
                    className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200 disabled:opacity-30"
                  >
                    <ArrowDown className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${dest.label}`}
                    onClick={() => onRemoveDestination(dest.id)}
                    className="rounded p-1 text-zinc-500 hover:bg-rose-500/15 hover:text-rose-400"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Primary Triage Actions */}
      <div className="grid shrink-0 grid-cols-3 gap-2 border-t border-zinc-800 pt-3">
        <button
          type="button"
          disabled={disabled}
          onClick={onKeep}
          className="flex flex-col items-center justify-center gap-0.5 rounded-xl border border-emerald-500/30 bg-emerald-500/15 px-2 py-2.5 text-xs font-semibold text-emerald-300 transition-colors hover:bg-emerald-500/25 disabled:opacity-40"
        >
          <span className="flex items-center gap-1">
            <Check className="h-3.5 w-3.5" />
            Keep
          </span>
          <kbd className="text-[10px] font-normal text-emerald-300/70">K</kbd>
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={onSkip}
          className="flex flex-col items-center justify-center gap-0.5 rounded-xl border border-zinc-700 bg-zinc-800 px-2 py-2.5 text-xs font-semibold text-zinc-200 transition-colors hover:bg-zinc-700 disabled:opacity-40"
        >
          <span className="flex items-center gap-1">
            <SkipForward className="h-3.5 w-3.5" />
            Skip
          </span>
          <kbd className="text-[10px] font-normal text-zinc-400">S</kbd>
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={onTrash}
          className="flex flex-col items-center justify-center gap-0.5 rounded-xl border border-rose-500/30 bg-rose-500/15 px-2 py-2.5 text-xs font-semibold text-rose-300 transition-colors hover:bg-rose-500/25 disabled:opacity-40"
        >
          <span className="flex items-center gap-1">
            <Trash2 className="h-3.5 w-3.5" />
            Trash
          </span>
          <kbd className="text-[10px] font-normal text-rose-300/70">Del</kbd>
        </button>
      </div>
    </aside>
  );
}
