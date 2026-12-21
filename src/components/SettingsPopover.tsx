import { useEffect, useRef, useState } from 'react';
import { Settings } from 'lucide-react';
import type { AppConfig } from '../types/sift';

interface SettingsPopoverProps {
  config: AppConfig;
  onUpdateSettings: (
    partial: Partial<
      Pick<AppConfig, 'largeFileThresholdBytes' | 'includeSubfolders' | 'skipSystemJunk'>
    >,
  ) => void;
}

const BYTES_PER_MB = 1_048_576;

export function SettingsPopover({ config, onUpdateSettings }: SettingsPopoverProps) {
  const [open, setOpen] = useState(false);
  const [mbDraft, setMbDraft] = useState(
    String(Math.max(1, Math.round(config.largeFileThresholdBytes / BYTES_PER_MB))),
  );
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMbDraft(String(Math.max(1, Math.round(config.largeFileThresholdBytes / BYTES_PER_MB))));
  }, [config.largeFileThresholdBytes]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  const commitThreshold = () => {
    const parsed = Number.parseInt(mbDraft, 10);
    if (!Number.isFinite(parsed) || parsed < 1) {
      setMbDraft(String(Math.max(1, Math.round(config.largeFileThresholdBytes / BYTES_PER_MB))));
      return;
    }
    const clamped = Math.min(parsed, 100_000);
    const bytes = clamped * BYTES_PER_MB;
    if (bytes !== config.largeFileThresholdBytes) {
      onUpdateSettings({ largeFileThresholdBytes: bytes });
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Settings"
        aria-expanded={open}
        className={`flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${
          open
            ? 'border-indigo-500/50 bg-indigo-500/15 text-indigo-300'
            : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
        }`}
      >
        <Settings className="h-4 w-4" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Scan settings"
          className="absolute right-0 top-10 z-50 w-72 rounded-xl border border-zinc-800 bg-zinc-900 p-4 shadow-2xl shadow-black/60"
        >
          <h3 className="mb-3 text-xs font-semibold text-zinc-300">Scan settings</h3>

          <div className="space-y-4">
            <div>
              <label
                htmlFor="sift-large-threshold"
                className="mb-1.5 block text-xs text-zinc-400"
              >
                Large file threshold (MB)
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="sift-large-threshold"
                  type="number"
                  min={1}
                  max={100000}
                  value={mbDraft}
                  onChange={(e) => setMbDraft(e.target.value)}
                  onBlur={commitThreshold}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      commitThreshold();
                      setOpen(false);
                    }
                  }}
                  className="w-24 rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 tabular-nums outline-none focus:border-indigo-500"
                />
                <span className="text-xs text-zinc-500">MB (default 100)</span>
              </div>
            </div>

            <label className="flex cursor-pointer items-start justify-between gap-3">
              <div>
                <div className="text-xs font-medium text-zinc-200">Include subfolders</div>
                <div className="text-[11px] text-zinc-500">
                  Scan recursively. Moves flatten into destination.
                </div>
              </div>
              <input
                type="checkbox"
                checked={config.includeSubfolders}
                onChange={(e) => onUpdateSettings({ includeSubfolders: e.target.checked })}
                className="mt-0.5 h-4 w-4 rounded border-zinc-600 bg-zinc-950 accent-indigo-500"
              />
            </label>

            <label className="flex cursor-pointer items-start justify-between gap-3">
              <div>
                <div className="text-xs font-medium text-zinc-200">Skip OS junk</div>
                <div className="text-[11px] text-zinc-500">
                  Ignore desktop.ini, Thumbs.db, and .DS_Store.
                </div>
              </div>
              <input
                type="checkbox"
                checked={config.skipSystemJunk}
                onChange={(e) => onUpdateSettings({ skipSystemJunk: e.target.checked })}
                className="mt-0.5 h-4 w-4 rounded border-zinc-600 bg-zinc-950 accent-indigo-500"
              />
            </label>
          </div>
        </div>
      )}
    </div>
  );
}
