import { Check, Copy, ExternalLink, FolderSearch } from 'lucide-react';
import { formatBytes, formatDate, getParentDir, isImageExtension } from '../lib/format';
import { toAssetUrl } from '../lib/tauri';
import type { DuplicateGroup, ScannedFile } from '../types/sift';

interface DuplicateGroupsProps {
  groups: DuplicateGroup[];
  selectedPaths: Set<string>;
  previewedPath?: string | null;
  onPreviewFile?: (path: string) => void;
  onHoverFile?: (path: string) => void;
  onToggleSelect: (path: string) => void;
  onSelectPaths: (paths: string[]) => void;
  onOpenFile: (path: string) => void;
  onRevealFile: (path: string) => void;
}

function getNewestIndex(files: ScannedFile[]): number {
  let newestIdx = 0;
  for (let i = 1; i < files.length; i += 1) {
    if (files[i].modifiedMs > files[newestIdx].modifiedMs) {
      newestIdx = i;
    }
  }
  return newestIdx;
}

function getOldestIndex(files: ScannedFile[]): number {
  let oldestIdx = 0;
  for (let i = 1; i < files.length; i += 1) {
    if (files[i].modifiedMs < files[oldestIdx].modifiedMs) {
      oldestIdx = i;
    }
  }
  return oldestIdx;
}

export function DuplicateGroups({
  groups,
  selectedPaths,
  previewedPath = null,
  onPreviewFile,
  onHoverFile,
  onToggleSelect,
  onSelectPaths,
  onOpenFile,
  onRevealFile,
}: DuplicateGroupsProps) {
  if (groups.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-white/[0.08] bg-[#19191b]/60 px-6 py-16 text-center">
        <Copy className="mb-3 h-7 w-7 text-[#85858b]" strokeWidth={1.5} />
        <h3 className="text-sm font-medium text-[#ededed]">No exact duplicates found</h3>
        <p className="mt-1 max-w-sm text-xs text-[#85858b]">
          Every scanned file in this folder has unique byte content.
        </p>
      </div>
    );
  }

  const selectGroupExcept = (group: DuplicateGroup, keepMode: 'newest' | 'oldest') => {
    if (group.files.length <= 1) return;
    const keepIdx =
      keepMode === 'newest' ? getNewestIndex(group.files) : getOldestIndex(group.files);
    const keepPath = group.files[keepIdx].path;
    const groupPaths = new Set(group.files.map((f) => f.path));

    const next = new Set(selectedPaths);
    for (const p of groupPaths) {
      next.delete(p);
    }
    for (const file of group.files) {
      if (file.path !== keepPath) {
        next.add(file.path);
      }
    }
    onSelectPaths(Array.from(next));
  };

  return (
    <div className="space-y-4">
      {groups.map((group) => {
        const newestIdx = getNewestIndex(group.files);
        const oldestIdx = getOldestIndex(group.files);

        return (
          <section
            key={group.hash}
            className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#19191b]/70"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] bg-[#19191b] px-4 py-2.5">
              <div className="flex items-center gap-3 text-xs">
                <span className="font-mono-num font-medium text-[#ededed]">
                  {group.files.length} copies
                </span>
                <span className="font-mono-num text-[#85858b]">
                  {formatBytes(group.sizeBytes)} each
                </span>
                <span className="font-mono-num text-[#e5a93c]">
                  {formatBytes(group.reclaimableBytes)} reclaimable
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => selectGroupExcept(group, 'newest')}
                  className="rounded-md border border-white/[0.08] bg-[#232325] px-2.5 py-1 text-xs font-medium text-[#ededed] transition-colors duration-150 hover:border-white/[0.16] hover:bg-[#2c2c30]"
                >
                  Select all except newest
                </button>
                <button
                  type="button"
                  onClick={() => selectGroupExcept(group, 'oldest')}
                  className="rounded-md border border-white/[0.08] bg-[#232325] px-2.5 py-1 text-xs font-medium text-[#ededed] transition-colors duration-150 hover:border-white/[0.16] hover:bg-[#2c2c30]"
                >
                  Select all except oldest
                </button>
              </div>
            </div>

            <div className="divide-y divide-white/[0.06]">
              {group.files.map((file, idx) => {
                const checked = selectedPaths.has(file.path);
                const isPreviewed = previewedPath === file.path;
                const isNewest = idx === newestIdx;
                const isOldest = idx === oldestIdx && newestIdx !== oldestIdx;
                const isImage = isImageExtension(file.extension);

                return (
                  <div
                    key={file.path}
                    onClick={() => onPreviewFile?.(file.path)}
                    onMouseEnter={() => onHoverFile?.(file.path)}
                    className={`relative flex cursor-pointer items-center gap-3 px-4 py-2 transition-colors duration-150 ${
                      isPreviewed
                        ? 'bg-[#232325]'
                        : checked
                          ? 'bg-white/[0.04]'
                          : 'hover:bg-[#232325]/60'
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
                        onChange={() => onToggleSelect(file.path)}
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
                        className="h-9 w-9 shrink-0 rounded-md border border-white/[0.08] bg-[#141415] object-cover"
                      />
                    ) : (
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-white/[0.08] bg-[#141415] text-[#85858b]">
                        <Copy className="h-4 w-4" strokeWidth={1.5} />
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-[13.5px] font-medium text-[#ededed]">
                          {file.name}
                        </span>
                        {isNewest && (
                          <span className="shrink-0 text-[11px] font-medium text-[#4cc38a]">
                            Newest
                          </span>
                        )}
                        {isOldest && (
                          <span className="shrink-0 text-[11px] text-[#85858b]">Oldest</span>
                        )}
                      </div>
                      <div className="truncate text-xs text-[#85858b]">
                        {getParentDir(file.path)}
                      </div>
                    </div>

                    <div className="font-mono-num shrink-0 text-right text-xs text-[#85858b]">
                      {formatDate(file.modifiedMs)}
                    </div>

                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="flex shrink-0 items-center gap-1"
                    >
                      <button
                        type="button"
                        onClick={() => onOpenFile(file.path)}
                        aria-label={`Open ${file.name}`}
                        title="Open file"
                        className="rounded-md p-1.5 text-[#85858b] transition-colors duration-150 hover:bg-white/[0.08] hover:text-[#ededed]"
                      >
                        <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.5} />
                      </button>
                      <button
                        type="button"
                        onClick={() => onRevealFile(file.path)}
                        aria-label={`Reveal ${file.name} in Explorer`}
                        title="Reveal in Explorer"
                        className="rounded-md p-1.5 text-[#85858b] transition-colors duration-150 hover:bg-white/[0.08] hover:text-[#ededed]"
                      >
                        <FolderSearch className="h-3.5 w-3.5" strokeWidth={1.5} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
