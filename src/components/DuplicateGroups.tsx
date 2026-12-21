import { Copy, ExternalLink, FolderSearch } from 'lucide-react';
import { formatBytes, formatDate, getParentDir } from '../lib/format';
import type { DuplicateGroup, ScannedFile } from '../types/sift';

interface DuplicateGroupsProps {
  groups: DuplicateGroup[];
  selectedPaths: Set<string>;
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
  onToggleSelect,
  onSelectPaths,
  onOpenFile,
  onRevealFile,
}: DuplicateGroupsProps) {
  if (groups.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-zinc-800/80 bg-zinc-900/40 px-6 py-16 text-center">
        <Copy className="mb-3 h-8 w-8 text-zinc-600" />
        <h3 className="text-sm font-medium text-zinc-200">No exact duplicates found</h3>
        <p className="mt-1 max-w-sm text-xs text-zinc-500">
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
    <div className="space-y-3">
      {groups.map((group) => {
        const newestIdx = getNewestIndex(group.files);
        const oldestIdx = getOldestIndex(group.files);

        return (
          <section
            key={group.hash}
            className="overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900/60"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 bg-zinc-900 px-4 py-2.5">
              <div className="flex items-center gap-3 text-xs">
                <span className="font-semibold text-zinc-100 tabular-nums">
                  {group.files.length} identical copies
                </span>
                <span className="text-zinc-500 tabular-nums">
                  {formatBytes(group.sizeBytes)} each
                </span>
                <span className="rounded-md bg-rose-500/10 px-1.5 py-0.5 font-medium text-rose-300 tabular-nums">
                  {formatBytes(group.reclaimableBytes)} reclaimable
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => selectGroupExcept(group, 'newest')}
                  className="rounded-md border border-zinc-700 bg-zinc-800/80 px-2.5 py-1 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-600 hover:bg-zinc-700"
                >
                  Select all except newest
                </button>
                <button
                  type="button"
                  onClick={() => selectGroupExcept(group, 'oldest')}
                  className="rounded-md border border-zinc-700 bg-zinc-800/80 px-2.5 py-1 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-600 hover:bg-zinc-700"
                >
                  Select all except oldest
                </button>
              </div>
            </div>

            <div className="divide-y divide-zinc-800/60">
              {group.files.map((file, idx) => {
                const checked = selectedPaths.has(file.path);
                const isNewest = idx === newestIdx;
                const isOldest = idx === oldestIdx && newestIdx !== oldestIdx;

                return (
                  <div
                    key={file.path}
                    className={`flex items-center gap-3 px-4 py-2.5 transition-colors ${
                      checked ? 'bg-indigo-500/10' : 'hover:bg-zinc-800/40'
                    }`}
                  >
                    <input
                      type="checkbox"
                      aria-label={`Select ${file.name}`}
                      checked={checked}
                      onChange={() => onToggleSelect(file.path)}
                      className="h-4 w-4 shrink-0 rounded border-zinc-600 bg-zinc-950 accent-indigo-500"
                    />

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium text-zinc-100">
                          {file.name}
                        </span>
                        {isNewest && (
                          <span className="shrink-0 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                            Newest
                          </span>
                        )}
                        {isOldest && (
                          <span className="shrink-0 rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-medium text-zinc-400">
                            Oldest
                          </span>
                        )}
                      </div>
                      <div className="truncate text-xs text-zinc-500">
                        {getParentDir(file.path)}
                      </div>
                    </div>

                    <div className="shrink-0 text-right text-xs text-zinc-400 tabular-nums">
                      {formatDate(file.modifiedMs)}
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onOpenFile(file.path)}
                        aria-label={`Open ${file.name}`}
                        title="Open file"
                        className="rounded-md p-1.5 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-200"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onRevealFile(file.path)}
                        aria-label={`Reveal ${file.name} in Explorer`}
                        title="Reveal in Explorer"
                        className="rounded-md p-1.5 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-200"
                      >
                        <FolderSearch className="h-3.5 w-3.5" />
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
