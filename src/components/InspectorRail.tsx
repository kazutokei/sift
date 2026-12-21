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
    <aside className="flex min-h-0 flex-col gap-4 overflow-y-auto rounded-xl border border-white/[0.08] bg-[#0f0f10] p-4">
      {/* File Name / Inline Rename */}
      <div className="space-y-2">
        {isRenaming ? (
          <form onSubmit={handleRenameSubmit} className="space-y-2">
            <label htmlFor="sift-rename-input" className="text-xs text-[#a1a1a6]">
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
              className="w-full rounded-lg border border-[#e5a93c]/70 bg-[#141415] px-2.5 py-1.5 text-sm text-[#ededed] outline-none"
            />
            {renameError && (
              <p role="alert" className="text-xs text-[#e5484d]">
                {renameError}
              </p>
            )}
            <div className="flex items-center gap-1.5">
              <button
                type="submit"
                className="btn-primary flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium"
              >
                <Check className="h-3 w-3" strokeWidth={2} />
                Save
              </button>
              <button
                type="button"
                onClick={onCancelRename}
                className="flex items-center gap-1 rounded-md border border-white/[0.08] bg-[#19191b] px-2.5 py-1 text-xs text-[#a1a1a6] hover:text-[#ededed]"
              >
                <X className="h-3 w-3" strokeWidth={1.5} />
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <div className="flex items-start justify-between gap-2">
            <h2 className="min-w-0 break-words text-[15px] font-medium leading-snug text-[#ededed]">
              {file.name}
            </h2>
            <button
              type="button"
              onClick={onStartRename}
              disabled={disabled}
              title="Rename file (R)"
              className="flex shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#19191b] px-2 py-1 text-xs text-[#a1a1a6] transition-colors duration-150 hover:border-white/[0.14] hover:text-[#ededed] disabled:opacity-40"
            >
              <Pencil className="h-3 w-3" strokeWidth={1.5} />
              <kbd className="keycap">R</kbd>
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 text-xs text-[#85858b]">
          <span>{CATEGORY_LABELS[file.category]}</span>
          {file.extension && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono-num">.{file.extension.toLowerCase()}</span>
            </>
          )}
          {file.isLarge && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-[#e5a93c]">Large</span>
            </>
          )}
        </div>
      </div>

      {/* Quick File Actions */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => onOpenFile(file.path)}
          className="flex h-8 items-center justify-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#19191b] px-2.5 text-xs font-medium text-[#ededed] transition-colors duration-150 hover:border-white/[0.14] hover:bg-[#232325]"
        >
          <ExternalLink className="h-3.5 w-3.5 text-[#85858b]" strokeWidth={1.5} />
          Open file
        </button>
        <button
          type="button"
          onClick={() => onRevealFile(file.path)}
          className="flex h-8 items-center justify-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#19191b] px-2.5 text-xs font-medium text-[#ededed] transition-colors duration-150 hover:border-white/[0.14] hover:bg-[#232325]"
        >
          <FolderSearch className="h-3.5 w-3.5 text-[#85858b]" strokeWidth={1.5} />
          Explorer
        </button>
      </div>

      {/* Metadata */}
      <dl className="grid grid-cols-2 gap-3 rounded-lg border border-white/[0.08] bg-[#141415] p-3 text-xs">
        <div>
          <dt className="text-[#85858b]">Size</dt>
          <dd className="font-mono-num mt-0.5 text-[#ededed]">{formatBytes(file.sizeBytes)}</dd>
        </div>
        {hasDimensions && (
          <div>
            <dt className="text-[#85858b]">Dimensions</dt>
            <dd className="font-mono-num mt-0.5 text-[#ededed]">
              {mediaMetadata.width} × {mediaMetadata.height}
            </dd>
          </div>
        )}
        {hasDuration && (
          <div>
            <dt className="text-[#85858b]">Duration</dt>
            <dd className="font-mono-num mt-0.5 text-[#ededed]">
              {formatDuration(mediaMetadata.durationSec ?? 0)}
            </dd>
          </div>
        )}
        <div>
          <dt className="text-[#85858b]">Modified</dt>
          <dd className="font-mono-num mt-0.5 text-[#ededed]">{formatDate(file.modifiedMs)}</dd>
        </div>
        <div>
          <dt className="text-[#85858b]">Created</dt>
          <dd className="font-mono-num mt-0.5 text-[#ededed]">{formatDate(file.createdMs)}</dd>
        </div>
        <div className="col-span-2">
          <dt className="text-[#85858b]">Path</dt>
          <dd className="font-mono-num mt-0.5 break-all text-[11px] text-[#a1a1a6]">{file.path}</dd>
        </div>
      </dl>

      {/* Pinned Destinations (1-9) */}
      <div className="flex flex-1 flex-col gap-2">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-medium text-[#85858b]">Pinned destinations</h3>
          {pinnedDestinations.length < 9 && (
            <button
              type="button"
              onClick={onAddDestination}
              className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-[#a1a1a6] transition-colors duration-150 hover:bg-[#19191b] hover:text-[#ededed]"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={1.5} />
              Add
            </button>
          )}
        </div>

        {pinnedDestinations.length === 0 ? (
          <div className="rounded-lg border border-dashed border-white/[0.10] bg-[#141415] p-3 text-center text-xs text-[#85858b]">
            Pin up to 9 folders to move files with keys 1–9
          </div>
        ) : (
          <div className="space-y-1">
            {pinnedDestinations.map((dest, idx) => (
              <div
                key={dest.id}
                className="flex items-center gap-1 rounded-lg border border-white/[0.08] bg-[#19191b] p-1"
              >
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onMoveToSlot(idx)}
                  className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors duration-150 hover:bg-[#232325] disabled:opacity-40"
                >
                  <kbd className="keycap shrink-0">{idx + 1}</kbd>
                  <FolderInput className="h-3.5 w-3.5 shrink-0 text-[#85858b]" strokeWidth={1.5} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-medium text-[#ededed]">
                      {dest.label}
                    </div>
                    <div className="truncate text-[11px] text-[#85858b]">{dest.path}</div>
                  </div>
                </button>
                <div className="flex shrink-0 items-center">
                  <button
                    type="button"
                    aria-label={`Move ${dest.label} up`}
                    disabled={idx === 0}
                    onClick={() => movePin(idx, -1)}
                    className="rounded p-1 text-[#85858b] hover:bg-[#232325] hover:text-[#ededed] disabled:opacity-30"
                  >
                    <ArrowUp className="h-3 w-3" strokeWidth={1.5} />
                  </button>
                  <button
                    type="button"
                    aria-label={`Move ${dest.label} down`}
                    disabled={idx === pinnedDestinations.length - 1}
                    onClick={() => movePin(idx, 1)}
                    className="rounded p-1 text-[#85858b] hover:bg-[#232325] hover:text-[#ededed] disabled:opacity-30"
                  >
                    <ArrowDown className="h-3 w-3" strokeWidth={1.5} />
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${dest.label}`}
                    onClick={() => onRemoveDestination(dest.id)}
                    className="rounded p-1 text-[#85858b] hover:bg-[#e5484d]/15 hover:text-[#e5484d]"
                  >
                    <X className="h-3 w-3" strokeWidth={1.5} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Primary Triage Actions */}
      <div className="grid shrink-0 grid-cols-3 gap-2 border-t border-white/[0.08] pt-3">
        <button
          type="button"
          disabled={disabled}
          onClick={onKeep}
          className="flex flex-col items-center justify-center gap-1 rounded-lg border border-[#4cc38a]/25 bg-[#4cc38a]/10 px-2 py-2.5 text-xs font-medium text-[#4cc38a] transition-colors duration-150 hover:bg-[#4cc38a]/20 disabled:opacity-40"
        >
          <span className="flex items-center gap-1">
            <Check className="h-3.5 w-3.5" strokeWidth={1.5} />
            Keep
          </span>
          <kbd className="keycap">K</kbd>
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={onSkip}
          className="flex flex-col items-center justify-center gap-1 rounded-lg border border-white/[0.08] bg-[#19191b] px-2 py-2.5 text-xs font-medium text-[#ededed] transition-colors duration-150 hover:border-white/[0.14] hover:bg-[#232325] disabled:opacity-40"
        >
          <span className="flex items-center gap-1">
            <SkipForward className="h-3.5 w-3.5 text-[#a1a1a6]" strokeWidth={1.5} />
            Skip
          </span>
          <kbd className="keycap">S</kbd>
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={onTrash}
          className="flex flex-col items-center justify-center gap-1 rounded-lg border border-[#e5484d]/25 bg-[#e5484d]/10 px-2 py-2.5 text-xs font-medium text-[#e5484d] transition-colors duration-150 hover:bg-[#e5484d]/20 disabled:opacity-40"
        >
          <span className="flex items-center gap-1">
            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
            Trash
          </span>
          <kbd className="keycap">Del</kbd>
        </button>
      </div>
    </aside>
  );
}
