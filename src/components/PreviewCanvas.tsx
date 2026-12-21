import { useEffect, useState } from 'react';
import {
  Archive,
  ExternalLink,
  File,
  FileText,
  Folder,
  FolderSearch,
  Loader2,
  Package,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { formatBytes, formatDate, isImageExtension } from '../lib/format';
import { getTextPreview, getZipPreview, toAssetUrl } from '../lib/tauri';
import type { ScannedFile, TextPreview, ZipPreview } from '../types/sift';

export interface MediaMetadata {
  width?: number;
  height?: number;
  durationSec?: number;
}

export interface PreviewCanvasProps {
  file: ScannedFile;
  releasingMedia?: boolean;
  compact?: boolean;
  onMediaMetadata?: (meta: MediaMetadata) => void;
  onOpenFile: (path: string) => void;
  onRevealFile: (path: string) => void;
}

const VIDEO_EXTS = new Set(['mp4', 'webm', 'mov']);
const AUDIO_EXTS = new Set(['mp3', 'wav', 'ogg', 'flac', 'm4a']);
const TEXT_EXTS = new Set([
  'txt',
  'md',
  'json',
  'csv',
  'xml',
  'yaml',
  'yml',
  'toml',
  'js',
  'ts',
  'tsx',
  'jsx',
  'py',
  'rs',
  'html',
  'css',
  'log',
  'sql',
  'sh',
  'ps1',
]);

export function isMediaExtension(ext: string): boolean {
  const lower = ext.toLowerCase();
  return VIDEO_EXTS.has(lower) || AUDIO_EXTS.has(lower);
}

export function getPreviewKind(ext: string) {
  const lower = ext.toLowerCase();
  if (isImageExtension(lower)) return 'image' as const;
  if (VIDEO_EXTS.has(lower)) return 'video' as const;
  if (AUDIO_EXTS.has(lower)) return 'audio' as const;
  if (lower === 'pdf') return 'pdf' as const;
  if (TEXT_EXTS.has(lower)) return 'text' as const;
  if (lower === 'zip') return 'zip' as const;
  return 'metadata' as const;
}

function FallbackMetadataCard({
  file,
  onOpenFile,
  onRevealFile,
  message,
  compact = false,
}: {
  file: ScannedFile;
  onOpenFile: (path: string) => void;
  onRevealFile: (path: string) => void;
  message?: string;
  compact?: boolean;
}) {
  const extLabel = file.extension ? `.${file.extension.toLowerCase()}` : 'No extension';
  const Icon =
    file.category === 'installers'
      ? Package
      : file.category === 'archives'
        ? Archive
        : file.category === 'documents'
          ? FileText
          : File;

  return (
    <div
      className={`flex w-full max-w-md flex-col items-center rounded-xl border border-white/[0.08] bg-[#19191b] text-center ${
        compact ? 'p-5' : 'p-8'
      }`}
    >
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl border border-white/[0.08] bg-[#141415] text-[#85858b]">
        <Icon className="h-6 w-6" strokeWidth={1.5} />
      </div>
      <span className="font-mono-num mb-2 rounded bg-[#232325] px-2 py-0.5 text-[11px] text-[#a1a1a6]">
        {extLabel}
      </span>
      <h3 className="max-w-full truncate text-sm font-medium text-[#ededed]">{file.name}</h3>
      <p className="mt-1 text-xs text-[#85858b]">
        {message ?? 'No inline preview available for this file type'}
      </p>

      <dl className="mt-4 grid w-full grid-cols-2 gap-3 rounded-lg border border-white/[0.08] bg-[#141415] p-3 text-left text-xs">
        <div>
          <dt className="text-[#85858b]">Size</dt>
          <dd className="font-mono-num mt-0.5 text-[#ededed]">{formatBytes(file.sizeBytes)}</dd>
        </div>
        <div>
          <dt className="text-[#85858b]">Modified</dt>
          <dd className="font-mono-num mt-0.5 text-[#ededed]">{formatDate(file.modifiedMs)}</dd>
        </div>
        {!compact && (
          <div className="col-span-2">
            <dt className="text-[#85858b]">Created</dt>
            <dd className="font-mono-num mt-0.5 text-[#ededed]">{formatDate(file.createdMs)}</dd>
          </div>
        )}
      </dl>

      {!compact && (
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => onOpenFile(file.path)}
            className="btn-primary flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium"
          >
            <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.5} />
            Open file
          </button>
          <button
            type="button"
            onClick={() => onRevealFile(file.path)}
            className="flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#232325] px-3.5 py-2 text-xs font-medium text-[#ededed] transition-colors duration-150 hover:border-white/[0.16]"
          >
            <FolderSearch className="h-3.5 w-3.5 text-[#a1a1a6]" strokeWidth={1.5} />
            Show in Explorer
          </button>
        </div>
      )}
    </div>
  );
}

export function PreviewCanvas({
  file,
  releasingMedia = false,
  compact = false,
  onMediaMetadata,
  onOpenFile,
  onRevealFile,
}: PreviewCanvasProps) {
  const kind = getPreviewKind(file.extension);
  const [zoomed, setZoomed] = useState(false);
  const [textPreview, setTextPreview] = useState<TextPreview | null>(null);
  const [zipPreview, setZipPreview] = useState<ZipPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setZoomed(false);
    setTextPreview(null);
    setZipPreview(null);
    setError(null);
    onMediaMetadata?.({});

    if (kind !== 'text' && kind !== 'zip') {
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);

    if (kind === 'text') {
      getTextPreview(file.path)
        .then((data) => {
          if (!cancelled) setTextPreview(data);
        })
        .catch((err: unknown) => {
          if (!cancelled) {
            setError(err instanceof Error ? err.message : String(err));
          }
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    } else {
      getZipPreview(file.path)
        .then((data) => {
          if (!cancelled) setZipPreview(data);
        })
        .catch((err: unknown) => {
          if (!cancelled) {
            setError(err instanceof Error ? err.message : String(err));
          }
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }

    return () => {
      cancelled = true;
    };
  }, [file.path, kind]);

  const assetUrl = toAssetUrl(file.path);

  return (
    <section
      aria-label="File preview"
      className={`relative flex min-h-0 flex-1 flex-col overflow-hidden bg-[#0f0f10] ${
        compact ? '' : 'rounded-xl border border-white/[0.08]'
      }`}
    >
      {kind === 'image' && (
        <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-auto p-4">
          <button
            type="button"
            aria-label={zoomed ? 'Zoom out' : 'Zoom in'}
            aria-pressed={zoomed}
            onClick={() => setZoomed((z) => !z)}
            className="absolute right-3 top-3 z-10 flex items-center gap-1.5 rounded-lg border border-white/[0.10] bg-[#19191b]/90 px-2.5 py-1.5 text-xs font-medium text-[#ededed] transition-colors duration-150 hover:bg-[#232325]"
          >
            {zoomed ? (
              <ZoomOut className="h-3.5 w-3.5 text-[#a1a1a6]" strokeWidth={1.5} />
            ) : (
              <ZoomIn className="h-3.5 w-3.5 text-[#a1a1a6]" strokeWidth={1.5} />
            )}
            <span>{zoomed ? 'Fit' : 'Zoom'}</span>
          </button>
          <img
            src={assetUrl}
            alt={file.name}
            onClick={() => setZoomed((z) => !z)}
            onLoad={(e) => {
              const el = e.currentTarget;
              if (el.naturalWidth > 0 && el.naturalHeight > 0) {
                onMediaMetadata?.({ width: el.naturalWidth, height: el.naturalHeight });
              }
            }}
            className={
              zoomed
                ? 'max-w-none cursor-zoom-out rounded-lg'
                : 'max-h-full max-w-full cursor-zoom-in rounded-lg object-contain'
            }
          />
        </div>
      )}

      {kind === 'video' && (
        <div className="flex min-h-0 flex-1 items-center justify-center bg-[#0a0a0b] p-4">
          {releasingMedia ? (
            <div className="flex flex-col items-center gap-2 text-xs text-[#85858b]">
              <Loader2 className="h-5 w-5 animate-spin text-[#a1a1a6]" />
              <span>Releasing media handle</span>
            </div>
          ) : (
            <video
              key={file.path}
              src={assetUrl}
              controls
              preload="metadata"
              onLoadedMetadata={(e) => {
                const el = e.currentTarget;
                onMediaMetadata?.({
                  width: el.videoWidth || undefined,
                  height: el.videoHeight || undefined,
                  durationSec: Number.isFinite(el.duration) ? el.duration : undefined,
                });
              }}
              className="max-h-full max-w-full rounded-lg outline-none"
            />
          )}
        </div>
      )}

      {kind === 'audio' && (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 p-6">
          <div className="flex h-16 w-16 items-center justify-center rounded-xl border border-white/[0.08] bg-[#19191b] text-[#a1a1a6]">
            <File className="h-7 w-7" strokeWidth={1.5} />
          </div>
          <div className="max-w-full truncate text-sm font-medium text-[#ededed]">
            {file.name}
          </div>
          {releasingMedia ? (
            <div className="flex items-center gap-2 text-xs text-[#85858b]">
              <Loader2 className="h-4 w-4 animate-spin text-[#a1a1a6]" />
              <span>Releasing audio handle</span>
            </div>
          ) : (
            <audio
              key={file.path}
              src={assetUrl}
              controls
              preload="metadata"
              onLoadedMetadata={(e) => {
                const el = e.currentTarget;
                onMediaMetadata?.({
                  durationSec: Number.isFinite(el.duration) ? el.duration : undefined,
                });
              }}
              className="w-full max-w-md"
            />
          )}
        </div>
      )}

      {kind === 'pdf' && (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex shrink-0 items-center justify-between border-b border-white/[0.08] bg-[#141415] px-4 py-2 text-xs">
            <span className="truncate text-[#a1a1a6]">PDF · {file.name}</span>
            <button
              type="button"
              onClick={() => onOpenFile(file.path)}
              className="ml-3 flex shrink-0 items-center gap-1.5 rounded-md border border-white/[0.08] bg-[#19191b] px-2.5 py-1 text-xs font-medium text-[#ededed] hover:bg-[#232325]"
            >
              <ExternalLink className="h-3.5 w-3.5 text-[#a1a1a6]" strokeWidth={1.5} />
              Open in default app
            </button>
          </div>
          <div className="min-h-0 flex-1 bg-[#141415]">
            <iframe
              src={assetUrl}
              title={file.name}
              className="h-full w-full border-0 bg-[#141415]"
            />
          </div>
        </div>
      )}

      {kind === 'text' && (
        <div className="flex min-h-0 flex-1 flex-col">
          {textPreview?.truncated && (
            <div className="shrink-0 border-b border-white/[0.08] bg-[#19191b] px-4 py-2 text-xs text-[#e5a93c]">
              Preview truncated to first 64 KB of {formatBytes(textPreview.totalBytes)}
            </div>
          )}
          <div className="min-h-0 flex-1 overflow-auto p-4">
            {loading ? (
              <div className="flex h-full items-center justify-center gap-2 text-xs text-[#85858b]">
                <Loader2 className="h-4 w-4 animate-spin text-[#a1a1a6]" />
                <span>Loading preview</span>
              </div>
            ) : error ? (
              <div className="flex h-full items-center justify-center">
                <FallbackMetadataCard
                  file={file}
                  compact={compact}
                  onOpenFile={onOpenFile}
                  onRevealFile={onRevealFile}
                  message={`Could not load text preview: ${error}`}
                />
              </div>
            ) : (
              <pre className="font-mono-num whitespace-pre-wrap break-words text-xs leading-relaxed text-[#ededed]/90">
                {textPreview?.content ?? ''}
              </pre>
            )}
          </div>
        </div>
      )}

      {kind === 'zip' && (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex shrink-0 items-center justify-between border-b border-white/[0.08] bg-[#141415] px-4 py-2 text-xs">
            <span className="flex items-center gap-2 font-medium text-[#ededed]">
              <Archive className="h-3.5 w-3.5 text-[#85858b]" strokeWidth={1.5} />
              Archive contents
            </span>
            {zipPreview && (
              <span className="font-mono-num text-[#85858b]">
                {zipPreview.truncated
                  ? `${zipPreview.entries.length} of ${zipPreview.totalEntries} (truncated)`
                  : `${zipPreview.totalEntries} ${zipPreview.totalEntries === 1 ? 'entry' : 'entries'}`}
              </span>
            )}
          </div>
          <div className="min-h-0 flex-1 overflow-auto">
            {loading ? (
              <div className="flex h-full items-center justify-center gap-2 text-xs text-[#85858b]">
                <Loader2 className="h-4 w-4 animate-spin text-[#a1a1a6]" />
                <span>Reading archive index</span>
              </div>
            ) : error ? (
              <div className="flex h-full items-center justify-center p-4">
                <FallbackMetadataCard
                  file={file}
                  compact={compact}
                  onOpenFile={onOpenFile}
                  onRevealFile={onRevealFile}
                  message={`Could not read ZIP contents: ${error}`}
                />
              </div>
            ) : !zipPreview || zipPreview.entries.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-[#85858b]">
                Archive is empty
              </div>
            ) : (
              <ul className="divide-y divide-white/[0.05]">
                {zipPreview.entries.map((entry, idx) => (
                  <li
                    key={`${entry.name}-${idx}`}
                    className="flex items-center justify-between gap-3 px-4 py-1.5 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      {entry.isDir ? (
                        <Folder className="h-3.5 w-3.5 shrink-0 text-[#a1a1a6]" strokeWidth={1.5} />
                      ) : (
                        <File className="h-3.5 w-3.5 shrink-0 text-[#85858b]" strokeWidth={1.5} />
                      )}
                      <span className="truncate font-mono text-[11.5px] text-[#ededed]">
                        {entry.name}
                      </span>
                      {entry.isDir && (
                        <span className="shrink-0 text-[10px] text-[#85858b]">dir</span>
                      )}
                    </div>
                    <span className="font-mono-num shrink-0 text-[#85858b]">
                      {entry.isDir ? '—' : formatBytes(entry.uncompressedBytes)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {kind === 'metadata' && (
        <div className="flex min-h-0 flex-1 items-center justify-center p-6">
          <FallbackMetadataCard
            file={file}
            compact={compact}
            onOpenFile={onOpenFile}
            onRevealFile={onRevealFile}
          />
        </div>
      )}
    </section>
  );
}
