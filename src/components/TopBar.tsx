import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  FolderOpen,
  Layers,
  LayoutGrid,
  RefreshCw,
  Undo2,
} from 'lucide-react';
import { formatBytes, getFolderName, normalizeFolderKey } from '../lib/format';
import type { AppConfig, DefaultFolders, ToastItem, UndoStatus, ViewMode } from '../types/sift';
import { SettingsPopover } from './SettingsPopover';

interface TopBarProps {
  activeFolder: string | null;
  defaultFolders: DefaultFolders;
  config: AppConfig;
  viewMode: ViewMode;
  remainingCount: number;
  activity: ToastItem[];
  onOpenRecycleBin: () => void;
  reclaimedBytes: number;
  undoStatus: UndoStatus;
  isScanning: boolean;
  canGoBack?: boolean;
  onGoBack?: () => void;
  onOpenFolder: (path: string) => void;
  onPickFolder: () => void;
  onRescan: () => void;
  onViewModeChange: (mode: ViewMode) => void;
  onUndo: () => void;
  onUpdateSettings: (
    partial: Partial<
      Pick<
        AppConfig,
        | 'largeFileThresholdBytes'
        | 'staleDaysThreshold'
        | 'includeSubfolders'
        | 'skipSystemJunk'
      >
    >,
  ) => void;
  onClearRecent: () => void;
  onOpenSetup?: () => void;
}

export function TopBar({
  activeFolder,
  defaultFolders,
  config,
  viewMode,
  remainingCount,
  activity,
  onOpenRecycleBin,
  reclaimedBytes,
  undoStatus,
  isScanning,
  canGoBack = false,
  onGoBack,
  onOpenFolder,
  onPickFolder,
  onRescan,
  onViewModeChange,
  onUndo,
  onUpdateSettings,
  onClearRecent,
  onOpenSetup,
}: TopBarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);
  const activityRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen && !activityOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (!activityRef.current?.contains(e.target as Node)) setActivityOpen(false);
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        setActivityOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [menuOpen, activityOpen]);

  const quickFolders = [
    { label: 'Downloads', path: defaultFolders.downloads },
    { label: 'Desktop', path: defaultFolders.desktop },
    { label: 'Documents', path: defaultFolders.documents },
  ].filter((item): item is { label: string; path: string } => Boolean(item.path));

  const recentFolders = config.recentFolders.filter(
    (p) => !quickFolders.some((q) => normalizeFolderKey(q.path) === normalizeFolderKey(p)),
  );

  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-white/[0.08] bg-[#0f0f10] px-4">
      {/* Left: Back + Brand + Folder Picker */}
      <div className="flex min-w-0 items-center gap-2">
        {onGoBack && (
          <button
            type="button"
            onClick={onGoBack}
            disabled={!canGoBack}
            aria-label="Back"
            title="Back (Alt+Left)"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-[#19191b] text-[#a1a1a6] transition-colors duration-150 hover:border-white/[0.14] hover:text-[#ededed] disabled:cursor-not-allowed disabled:opacity-30"
          >
            <ArrowLeft className="h-4 w-4" strokeWidth={1.5} />
          </button>
        )}

        <div className="flex shrink-0 items-center gap-2 px-1.5">
          <span
            aria-hidden="true"
            className="flex h-5 w-5 items-center justify-center text-[#ededed]"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <path
                d="M2 3.5H14M4 8H12M6.5 12.5H9.5"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </svg>
          </span>
          <span className="text-[15px] font-medium tracking-[-0.01em] text-[#ededed]">Sift</span>
        </div>

        <div className="mx-1 h-4 w-px bg-white/[0.08]" />

        <div ref={menuRef} className="relative min-w-0">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            className="flex h-8 max-w-[240px] items-center gap-2 rounded-lg border border-white/[0.08] bg-[#19191b] px-2.5 text-xs font-medium text-[#ededed] transition-colors duration-150 hover:border-white/[0.14] hover:bg-[#232325]"
          >
            <FolderOpen className="h-4 w-4 shrink-0 text-[#85858b]" strokeWidth={1.5} />
            <span className="truncate">
              {activeFolder ? getFolderName(activeFolder) : 'Choose folder'}
            </span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#85858b]" strokeWidth={1.5} />
          </button>

          {menuOpen && (
            <div className="absolute left-0 top-10 z-50 max-h-[calc(100vh-5rem)] w-72 overflow-y-auto rounded-xl border border-white/[0.10] bg-[#19191b] p-1.5 shadow-2xl shadow-black/60">
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onPickFolder();
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[#ededed] hover:bg-[#232325]"
              >
                <FolderOpen className="h-4 w-4 text-[#a1a1a6]" strokeWidth={1.5} />
                Browse folder
              </button>

              {quickFolders.length > 0 && (
                <div className="mt-1 border-t border-white/[0.08] pt-1">
                  <div className="px-2.5 py-1 text-[11px] font-medium text-[#85858b]">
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
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs text-[#ededed] hover:bg-[#232325]"
                    >
                      <span className="truncate font-medium">{item.label}</span>
                      <span className="font-mono-num ml-2 max-w-[140px] truncate text-[11px] text-[#85858b]">
                        {item.path}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {recentFolders.length > 0 && (
                <div className="mt-1 border-t border-white/[0.08] pt-1">
                  <div className="px-2.5 py-1 text-[11px] font-medium text-[#85858b]">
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
                      className="flex w-full flex-col rounded-lg px-2.5 py-1.5 text-left hover:bg-[#232325]"
                    >
                      <span className="truncate text-xs font-medium text-[#ededed]">
                        {getFolderName(folder)}
                      </span>
                      <span className="font-mono-num truncate text-[11px] text-[#85858b]">
                        {folder}
                      </span>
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
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-[#19191b] text-[#85858b] transition-colors duration-150 hover:border-white/[0.14] hover:text-[#ededed] disabled:opacity-40"
          >
            <RefreshCw
              className={`h-4 w-4 ${isScanning ? 'animate-spin' : ''}`}
              strokeWidth={1.5}
            />
          </button>
        )}
      </div>

      {/* Center: Mode Switcher */}
      <div
        role="tablist"
        aria-label="View mode"
        className="flex shrink-0 items-center rounded-lg border border-white/[0.08] bg-[#141415] p-0.5"
      >
        <button
          type="button"
          role="tab"
          aria-selected={viewMode === 'quickSweep'}
          onClick={() => onViewModeChange('quickSweep')}
          className={`flex h-7 items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors duration-150 ${
            viewMode === 'quickSweep'
              ? 'active-surface text-[#ededed]'
              : 'text-[#85858b] hover:text-[#a1a1a6]'
          }`}
        >
          <LayoutGrid className="h-3.5 w-3.5" strokeWidth={1.5} />
          Quick Sweep
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={viewMode === 'rapidTriage'}
          onClick={() => onViewModeChange('rapidTriage')}
          className={`flex h-7 items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors duration-150 ${
            viewMode === 'rapidTriage'
              ? 'active-surface text-[#ededed]'
              : 'text-[#85858b] hover:text-[#a1a1a6]'
          }`}
        >
          <Layers className="h-3.5 w-3.5" strokeWidth={1.5} />
          Rapid Triage
        </button>
      </div>

      {/* Right: Counters, Undo, Settings */}
      <div className="flex shrink-0 items-center gap-3">
        <div className="hidden items-center gap-3 text-xs sm:flex">
          <div className="flex items-center gap-1.5">
            <span className="text-[#85858b]">Remaining</span>
            <span className="font-mono-num text-[#ededed]">{remainingCount}</span>
          </div>
          <div className="h-3 w-px bg-white/[0.08]" />
          <div ref={activityRef} className="relative">
            <button
              type="button"
              aria-expanded={activityOpen}
              title="Session activity and Recycle Bin"
              className="flex items-center gap-1.5 text-[#a1a1a6] hover:text-white"
              onClick={() => setActivityOpen((open) => !open)}
            >
              Recycled
              <span className={reclaimedBytes ? 'font-mono-num text-[#4cc38a]' : 'font-mono-num'}>
                {formatBytes(reclaimedBytes)}
              </span>
              <ChevronDown size={13} />
            </button>
            {activityOpen && (
              <div role="dialog" aria-label="Session activity" className="absolute right-0 top-8 z-50 w-80 rounded-lg border border-white/10 bg-[#19191b] shadow-xl">
                <h3 className="px-3 py-2.5 font-medium">Session activity</h3>
                <ol className="max-h-[45vh] overflow-auto px-3 text-[#a1a1a6]">
                  {activity.length === 0 && <li className="pb-3">No activity yet</li>}
                  {activity.map((item) => (
                    <li key={item.id} className="break-words border-t border-white/10 py-2">{item.message}</li>
                  ))}
                </ol>
                <button type="button" onClick={() => { setActivityOpen(false); onOpenRecycleBin(); }}
                  className="w-full border-t border-white/10 px-3 py-2.5 text-left hover:bg-white/5">
                  Open Recycle Bin
                </button>
              </div>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={onUndo}
          disabled={undoStatus.count === 0}
          title={undoStatus.latestLabel ?? 'Nothing to undo'}
          className="flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#19191b] px-2.5 text-xs font-medium text-[#ededed] transition-colors duration-150 hover:border-white/[0.14] hover:bg-[#232325] disabled:cursor-not-allowed disabled:opacity-35"
        >
          <Undo2 className="h-3.5 w-3.5 text-[#a1a1a6]" strokeWidth={1.5} />
          <span>Undo</span>
          {undoStatus.count > 0 && (
            <span className="font-mono-num text-[11px] text-[#e5a93c]">{undoStatus.count}</span>
          )}
        </button>

        <SettingsPopover
          config={config}
          onUpdateSettings={onUpdateSettings}
          onClearRecent={onClearRecent}
          onOpenSetup={onOpenSetup}
        />
      </div>
    </header>
  );
}
