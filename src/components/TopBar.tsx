import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  FolderOpen,
  Layers,
  LayoutGrid,
  RefreshCw,
  Undo2,
} from 'lucide-react';
import { formatBytes, getFolderName } from '../lib/format';
import type { AppConfig, DefaultFolders, UndoStatus, ViewMode } from '../types/sift';
import { SettingsPopover } from './SettingsPopover';

interface TopBarProps {
  activeFolder: string | null;
  defaultFolders: DefaultFolders;
  config: AppConfig;
  viewMode: ViewMode;
  remainingCount: number;
  reclaimedBytes: number;
  undoStatus: UndoStatus;
  isScanning: boolean;
  onOpenFolder: (path: string) => void;
  onPickFolder: () => void;
  onRescan: () => void;
  onViewModeChange: (mode: ViewMode) => void;
  onUndo: () => void;
  onUpdateSettings: (
    partial: Partial<
      Pick<AppConfig, 'largeFileThresholdBytes' | 'includeSubfolders' | 'skipSystemJunk'>
    >,
  ) => void;
}

export function TopBar({
  activeFolder,
  defaultFolders,
  config,
  viewMode,
  remainingCount,
  reclaimedBytes,
  undoStatus,
  isScanning,
  onOpenFolder,
  onPickFolder,
  onRescan,
  onViewModeChange,
  onUndo,
  onUpdateSettings,
}: TopBarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [menuOpen]);

  const quickFolders = [
    { label: 'Downloads', path: defaultFolders.downloads },
    { label: 'Desktop', path: defaultFolders.desktop },
    { label: 'Documents', path: defaultFolders.documents },
  ].filter((item): item is { label: string; path: string } => Boolean(item.path));

  const recentFolders = config.recentFolders.filter(
    (p) => !quickFolders.some((q) => q.path.toLowerCase() === p.toLowerCase()),
  );

  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-zinc-800/80 bg-zinc-950 px-4">
      {/* Left: Brand + Folder Picker */}
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex shrink-0 items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-500/20 text-indigo-400">
            <Layers className="h-4 w-4" />
          </div>
          <span className="text-sm font-semibold tracking-tight text-zinc-100">Sift</span>
        </div>

        <div className="h-5 w-px bg-zinc-800" />

        <div ref={menuRef} className="relative min-w-0">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            className="flex h-8 max-w-[260px] items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-700 hover:bg-zinc-800/80"
          >
            <FolderOpen className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
            <span className="truncate">
              {activeFolder ? getFolderName(activeFolder) : 'Choose folder...'}
            </span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
          </button>

          {menuOpen && (
            <div className="absolute left-0 top-10 z-50 w-72 rounded-xl border border-zinc-800 bg-zinc-900 p-1.5 shadow-2xl shadow-black/60">
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onPickFolder();
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-indigo-300 hover:bg-indigo-500/15"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                Browse folder...
              </button>

              {quickFolders.length > 0 && (
                <div className="mt-1 border-t border-zinc-800 pt-1">
                  <div className="px-2.5 py-1 text-[11px] font-medium text-zinc-500">
                    Quick picks
                  </div>
                  {quickFolders.map((item) => (
                    <button
                      key={item.path}
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenFolder(item.path);
                      }}
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800"
                    >
                      <span className="truncate font-medium">{item.label}</span>
                      <span className="ml-2 max-w-[140px] truncate text-[11px] text-zinc-500">
                        {item.path}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {recentFolders.length > 0 && (
                <div className="mt-1 border-t border-zinc-800 pt-1">
                  <div className="px-2.5 py-1 text-[11px] font-medium text-zinc-500">
                    Recent
                  </div>
                  {recentFolders.map((folder) => (
                    <button
                      key={folder}
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenFolder(folder);
                      }}
                      className="flex w-full flex-col rounded-lg px-2.5 py-1.5 text-left hover:bg-zinc-800"
                    >
                      <span className="truncate text-xs font-medium text-zinc-200">
                        {getFolderName(folder)}
                      </span>
                      <span className="truncate text-[11px] text-zinc-500">{folder}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {activeFolder && (
          <button
            type="button"
            onClick={onRescan}
            disabled={isScanning}
            aria-label="Rescan folder"
            title="Rescan folder"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-400 transition-colors hover:border-zinc-700 hover:text-zinc-200 disabled:opacity-40"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isScanning ? 'animate-spin' : ''}`} />
          </button>
        )}
      </div>

      {/* Center: Mode Switcher */}
      <div
        role="tablist"
        aria-label="View mode"
        className="flex shrink-0 items-center rounded-lg border border-zinc-800 bg-zinc-900 p-0.5"
      >
        <button
          type="button"
          role="tab"
          aria-selected={viewMode === 'quickSweep'}
          onClick={() => onViewModeChange('quickSweep')}
          className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
            viewMode === 'quickSweep'
              ? 'bg-zinc-800 text-zinc-100 shadow-sm'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <LayoutGrid className="h-3.5 w-3.5" />
          Quick Sweep
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={viewMode === 'rapidTriage'}
          onClick={() => onViewModeChange('rapidTriage')}
          className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
            viewMode === 'rapidTriage'
              ? 'bg-zinc-800 text-zinc-100 shadow-sm'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Layers className="h-3.5 w-3.5" />
          Rapid Triage
        </button>
      </div>

      {/* Right: Counters, Undo, Settings */}
      <div className="flex shrink-0 items-center gap-3">
        <div className="hidden items-center gap-3 text-xs sm:flex">
          <div className="flex items-center gap-1.5">
            <span className="text-zinc-500">Remaining</span>
            <span className="rounded-md bg-zinc-900 px-1.5 py-0.5 font-medium text-zinc-200 tabular-nums">
              {remainingCount}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-zinc-500">Reclaimed</span>
            <span className="rounded-md bg-emerald-500/10 px-1.5 py-0.5 font-medium text-emerald-400 tabular-nums">
              {formatBytes(reclaimedBytes)}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={onUndo}
          disabled={undoStatus.count === 0}
          title={undoStatus.latestLabel ?? 'Nothing to undo'}
          className="flex h-8 items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-700 hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Undo2 className="h-3.5 w-3.5" />
          <span>Undo</span>
          {undoStatus.count > 0 && (
            <span className="flex h-4 min-w-[16px] items-center justify-center rounded-full bg-indigo-500/25 px-1 text-[10px] font-semibold text-indigo-300 tabular-nums">
              {undoStatus.count}
            </span>
          )}
        </button>

        <SettingsPopover config={config} onUpdateSettings={onUpdateSettings} />
      </div>
    </header>
  );
}
