import { useEffect, useRef, useState } from 'react';
import { Settings } from 'lucide-react';
import type { AppConfig } from '../types/sift';

interface SettingsPopoverProps {
  config: AppConfig;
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

const BYTES_PER_MB = 1_048_576;

function ToggleSwitch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative mt-0.5 flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-150 ${
        checked
          ? 'border-[#ededed] bg-[#ededed]'
          : 'border-white/[0.12] bg-[#141415]'
      }`}
    >
      <span
        className={`h-3.5 w-3.5 rounded-full transition-transform duration-150 ${
          checked ? 'translate-x-[18px] bg-[#141415]' : 'translate-x-[2px] bg-[#85858b]'
        }`}
      />
    </button>
  );
}

export function SettingsPopover({ config, onUpdateSettings, onClearRecent, onOpenSetup }: SettingsPopoverProps) {
  const [open, setOpen] = useState(false);
  const [mbDraft, setMbDraft] = useState(
    String(Math.max(1, Math.round(config.largeFileThresholdBytes / BYTES_PER_MB))),
  );
  const [daysDraft, setDaysDraft] = useState(String(Math.max(1, config.staleDaysThreshold)));
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMbDraft(String(Math.max(1, Math.round(config.largeFileThresholdBytes / BYTES_PER_MB))));
  }, [config.largeFileThresholdBytes]);

  useEffect(() => {
    setDaysDraft(String(Math.max(1, config.staleDaysThreshold)));
  }, [config.staleDaysThreshold]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        commitThreshold();
        commitDays();
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        commitThreshold();
        commitDays();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  });

  const commitThreshold = () => {
    const parsed = Number.parseInt(mbDraft, 10);
    if (!Number.isFinite(parsed) || parsed < 1) {
      setMbDraft(String(Math.max(1, Math.round(config.largeFileThresholdBytes / BYTES_PER_MB))));
      return;
    }
    const clamped = Math.min(parsed, 100_000);
    setMbDraft(String(clamped));
    const bytes = clamped * BYTES_PER_MB;
    if (bytes !== config.largeFileThresholdBytes) {
      onUpdateSettings({ largeFileThresholdBytes: bytes });
    }
  };

  const commitDays = () => {
    const parsed = Number.parseInt(daysDraft, 10);
    if (!Number.isFinite(parsed) || parsed < 1) {
      setDaysDraft(String(Math.max(1, config.staleDaysThreshold)));
      return;
    }
    const clamped = Math.min(parsed, 3650);
    setDaysDraft(String(clamped));
    if (clamped !== config.staleDaysThreshold) {
      onUpdateSettings({ staleDaysThreshold: clamped });
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Settings"
        aria-expanded={open}
        title="Scan settings"
        className={`flex h-8 w-8 items-center justify-center rounded-lg border transition-colors duration-150 ${
          open
            ? 'active-surface border-white/[0.14] text-[#ededed]'
            : 'border-white/[0.08] bg-[#19191b] text-[#85858b] hover:border-white/[0.14] hover:text-[#ededed]'
        }`}
      >
        <Settings className="h-4 w-4" strokeWidth={1.5} />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Scan settings"
          className="absolute right-0 top-10 z-50 max-h-[calc(100vh-5rem)] w-72 overflow-y-auto rounded-xl border border-white/[0.10] bg-[#19191b] p-4 shadow-2xl shadow-black/60"
        >
          <h3 className="mb-3 text-[13px] font-medium text-[#ededed]">Scan settings</h3>

          <div className="space-y-4">
            <div>
              <label
                htmlFor="sift-large-threshold"
                className="mb-1.5 block text-xs text-[#a1a1a6]"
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
                  className="font-mono-num w-24 rounded-lg border border-white/[0.10] bg-[#141415] px-2.5 py-1.5 text-xs text-[#ededed] outline-none focus:border-[#e5a93c]/70"
                />
                <span className="text-xs text-[#85858b]">MB (default 100)</span>
              </div>
            </div>

            <div>
              <label
                htmlFor="sift-stale-days"
                className="mb-1.5 block text-xs text-[#a1a1a6]"
              >
                Old file threshold (days)
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="sift-stale-days"
                  type="number"
                  min={1}
                  max={3650}
                  value={daysDraft}
                  onChange={(e) => setDaysDraft(e.target.value)}
                  onBlur={commitDays}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      commitDays();
                      setOpen(false);
                    }
                  }}
                  className="font-mono-num w-24 rounded-lg border border-white/[0.10] bg-[#141415] px-2.5 py-1.5 text-xs text-[#ededed] outline-none focus:border-[#e5a93c]/70"
                />
                <span className="text-xs text-[#85858b]">days (default 90)</span>
              </div>
            </div>

            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-medium text-[#ededed]">Include subfolders</div>
                <div className="text-[11px] text-[#85858b]">
                  Scan recursively. Moves flatten into destination.
                </div>
              </div>
              <ToggleSwitch
                label="Include subfolders"
                checked={config.includeSubfolders}
                onChange={(checked) => onUpdateSettings({ includeSubfolders: checked })}
              />
            </div>

            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-medium text-[#ededed]">Skip OS junk</div>
                <div className="text-[11px] text-[#85858b]">
                  Ignore desktop.ini, Thumbs.db, and .DS_Store.
                </div>
              </div>
              <ToggleSwitch
                label="Skip OS junk"
                checked={config.skipSystemJunk}
                onChange={(checked) => onUpdateSettings({ skipSystemJunk: checked })}
              />
            </div>

            <button
              type="button"
              disabled={!config.recentFolders.length}
              onClick={onClearRecent}
              className="text-xs text-[#a1a1a6] hover:text-white disabled:opacity-50"
            >
              {config.recentFolders.length ? 'Clear recent folders' : 'No recent folders'}
            </button>

            {onOpenSetup && (
              <div className="border-t border-white/[0.08] pt-3">
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onOpenSetup();
                  }}
                  className="w-full rounded-lg border border-white/[0.08] bg-[#141415] px-2.5 py-2 text-left text-xs text-[#a1a1a6] transition-colors duration-150 hover:border-white/[0.14] hover:text-[#ededed]"
                >
                  Privacy, terms & access check
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
