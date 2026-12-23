import { useEffect, useState } from 'react';
import { Check, FolderSearch, FolderX, Trash2 } from 'lucide-react';
import { formatDate } from '../lib/format';
import type { EmptyFolder } from '../types/sift';

interface EmptyFoldersViewProps {
  folders: EmptyFolder[];
  onTrashFolders: (paths: string[]) => Promise<unknown> | void;
  onRevealFolder: (path: string) => void;
}

export function EmptyFoldersView({
  folders,
  onTrashFolders,
  onRevealFolder,
}: EmptyFoldersViewProps) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmTrash, setConfirmTrash] = useState(false);

  useEffect(() => {
    setConfirmTrash(false);
  }, [selected, folders]);

  useEffect(() => {
    if (!confirmTrash) return;
    const t = setTimeout(() => setConfirmTrash(false), 4000);
    return () => clearTimeout(t);
  }, [confirmTrash]);

  useEffect(() => {
    const valid = new Set(folders.map((f) => f.path));
    setSelected((prev) => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Set<string>();
      for (const p of prev) {
        if (valid.has(p)) next.add(p);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [folders]);

  if (folders.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-white/[0.08] bg-[#19191b]/60 px-6 py-16 text-center">
        <FolderX className="mb-3 h-7 w-7 text-[#85858b]" strokeWidth={1.5} />
        <h3 className="text-sm font-medium text-[#ededed]">No empty folders found</h3>
        <p className="mt-1 max-w-sm text-xs text-[#85858b]">
          Every subfolder here contains files. Folders containing only OS junk count as empty.
        </p>
      </div>
    );
  }

  const allSelected = selected.size === folders.length;

  const toggleAll = () => {
    if (allSelected) {
      setSelected(new Set());
    } else {
      setSelected(new Set(folders.map((f) => f.path)));
    }
  };

  const toggleOne = (path: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const handleTrashSelected = async () => {
    const list = Array.from(selected);
    if (list.length === 0) return;
    if (list.length > 1 && !confirmTrash) {
      setConfirmTrash(true);
      return;
    }
    setConfirmTrash(false);
    await onTrashFolders(list);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-[#19191b] px-4 py-2.5">
        <div className="flex items-center gap-3 text-xs">
          <span className="font-mono-num font-medium text-[#ededed]">
            {folders.length} empty {folders.length === 1 ? 'folder' : 'folders'}
          </span>
          <button
            type="button"
            onClick={toggleAll}
            className="rounded px-2 py-0.5 text-xs text-[#a1a1a6] transition-colors duration-150 hover:bg-[#232325] hover:text-[#ededed]"
          >
            {allSelected ? 'Clear selection' : `Select all (${folders.length})`}
          </button>
        </div>

        <button
          type="button"
          disabled={selected.size === 0}
          onClick={() => void handleTrashSelected()}
          className="flex h-7 items-center gap-1.5 rounded-md border border-[#e5484d]/30 bg-[#e5484d]/15 px-2.5 text-xs font-medium text-[#f26d72] transition-colors duration-150 hover:bg-[#e5484d]/25 disabled:cursor-not-allowed disabled:opacity-35"
        >
          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
          {confirmTrash
            ? `Confirm trash (${selected.size})`
            : `Trash selected${selected.size > 0 ? ` (${selected.size})` : ''}`}
        </button>
      </div>

      <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#19191b]/70 divide-y divide-white/[0.06]">
        {folders.map((folder) => {
          const checked = selected.has(folder.path);
          return (
            <div
              key={folder.path}
              className={`flex items-center gap-3 px-4 py-2.5 transition-colors duration-150 ${
                checked ? 'bg-white/[0.04]' : 'hover:bg-[#232325]/60'
              }`}
            >
              <label className="relative flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center">
                <input
                  type="checkbox"
                  aria-label={`Select ${folder.name}`}
                  checked={checked}
                  onChange={() => toggleOne(folder.path)}
                  className="peer h-4 w-4 cursor-pointer appearance-none rounded border border-white/[0.20] bg-[#141415] transition-colors duration-150 checked:border-[#ededed] checked:bg-[#ededed] hover:border-white/[0.35]"
                />
                <Check
                  aria-hidden="true"
                  className="pointer-events-none absolute h-3 w-3 text-[#141415] opacity-0 peer-checked:opacity-100"
                  strokeWidth={2.5}
                />
              </label>

              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-white/[0.08] bg-[#141415] text-[#85858b]">
                <FolderX className="h-4 w-4" strokeWidth={1.5} />
              </div>

              <div className="min-w-0 flex-1">
                <div className="truncate text-[13.5px] font-medium text-[#ededed]">
                  {folder.name}
                </div>
                <div className="font-mono-num truncate text-xs text-[#85858b]">{folder.path}</div>
              </div>

              <div className="font-mono-num hidden shrink-0 text-right text-xs text-[#85858b] sm:block">
                {formatDate(folder.modifiedMs)}
              </div>

              <button
                type="button"
                onClick={() => onRevealFolder(folder.path)}
                aria-label={`Reveal ${folder.name} in Explorer`}
                title="Reveal in Explorer"
                className="rounded-md p-1.5 text-[#85858b] transition-colors duration-150 hover:bg-white/[0.08] hover:text-[#ededed]"
              >
                <FolderSearch className="h-3.5 w-3.5" strokeWidth={1.5} />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
