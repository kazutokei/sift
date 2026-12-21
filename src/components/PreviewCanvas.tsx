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
import { formatBytes, formatDate } from '../lib/format';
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
  onMediaMetadata?: (meta: MediaMetadata) => void;
  onOpenFile: (path: string) => void;
  onRevealFile: (path: string) => void;
}

const IMAGE_EXTS = new Set([
  'png',
  'jpg',
  'jpeg',
  'webp',
  'gif',
  'bmp',
  'ico',
  'svg',
  'avif',
]);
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

function getPreviewKind(ext: string) {
  const lower = ext.toLowerCase();
  if (IMAGE_EXTS.has(lower)) return 'image' as const;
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
}: {
  file: ScannedFile;
  onOpenFile: (path: string) => void;
  onRevealFile: (path: string) => void;
  message?: string;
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
    <div className="flex max-w-md flex-col items-center rounded-2xl border border-zinc-800 bg-zinc-900/80 p-8 text-center shadow-xl shadow-black/40">
      <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-950 text-zinc-400">
        <Icon className="h-8 w-8" />
      </div>
      <span className="mb-2 rounded-md bg-zinc-800 px-2 py-0.5 text-xs font-medium text-zinc-300">
        {extLabel}
      </span>
      <h3 className="max-w-full truncate text-base font-semibold text-zinc-100">
        {file.name}
      </h3>
      <p className="mt-1 text-xs text-zinc-400">
        {message ?? 'No inline preview available for this file type.'}
      </p>

      <dl className="mt-5 grid w-full grid-cols-2 gap-3 rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3 text-left text-xs">
        <div>
          <dt className="text-zinc-500">Size</dt>
          <dd className="mt-0.5 font-medium text-zinc-200 tabular-nums">
            {formatBytes(file.sizeBytes)}
          </dd>
        </div>
        <div>
          <dt className="text-zinc-500">Modified</dt>
          <dd className="mt-0.5 font-medium text-zinc-200 tabular-nums">
            {formatDate(file.modifiedMs)}
          </dd>
        </div>
        <div className="col-span-2">
          <dt className="text-zinc-500">Created</dt>
          <dd className="mt-0.5 font-medium text-zinc-200 tabular-nums">
            {formatDate(file.createdMs)}
          </dd>
        </div>
      </dl>

      <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
        <button
          type="button"
          onClick={() => onOpenFile(file.path)}
          className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-indigo-500"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          Open File
        </button>
        <button
          type="button"
          onClick={() => onRevealFile(file.path)}
          className="flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800 px-3.5 py-2 text-xs font-medium text-zinc-200 transition-colors hover:bg-zinc-700"
        >
          <FolderSearch className="h-3.5 w-3.5" />
          Show in Explorer
        </button>
      </div>
    </div>
  );
}

export function PreviewCanvas({
  file,
  releasingMedia = false,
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
      className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950"
    >
      {kind === 'image' && (
        <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-auto bg-[radial-gradient(#27272a_1px,transparent_1px)] [background-size:16px_16px] p-4">
          <button
            type="button"
            aria-label={zoomed ? 'Zoom out' : 'Zoom in'}
            aria-pressed={zoomed}
            onClick={() => setZoomed((z) => !z)}
            className="absolute right-4 top-4 z-10 flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900/90 px-2.5 py-1.5 text-xs font-medium text-zinc-200 backdrop-blur hover:bg-zinc-800"
          >
            {zoomed ? <ZoomOut className="h-3.5 w-3.5" /> : <ZoomIn className="h-3.5 w-3.5" />}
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
                ? 'max-w-none cursor-zoom-out rounded-lg shadow-2xl'
                : 'max-h-full max-w-full cursor-zoom-in rounded-lg object-contain shadow-2xl'
            }
          />
        </div>
      )}

      {kind === 'video' && (
        <div className="flex min-h-0 flex-1 items-center justify-center bg-black p-4">
          {releasingMedia ? (
            <div className="flex flex-col items-center gap-2 text-xs text-zinc-400">
              <Loader2 className="h-5 w-5 animate-spin text-indigo-400" />
              <span>Releasing media handle...</span>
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
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-5 p-8">
          <div className="flex h-20 w-20 items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-900 text-indigo-400">
            <File className="h-9 w-9" />
          </div>
          <div className="max-w-md truncate text-sm font-medium text-zinc-100">
            {file.name}
          </div>
          {releasingMedia ? (
            <div className="flex items-center gap-2 text-xs text-zinc-400">
              <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
              <span>Releasing audio handle...</span>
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
          <div className="flex shrink-0 items-center justify-between border-b border-zinc-800 bg-zinc-900/70 px-4 py-2 text-xs">
            <span className="truncate text-zinc-400">PDF Document · {file.name}</span>
            <button
              type="button"
              onClick={() => onOpenFile(file.path)}
              className="ml-3 flex shrink-0 items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Open in default app
            </button>
          </div>
          <div className="min-h-0 flex-1 bg-zinc-900">
            <iframe
              src={assetUrl}
              title={file.name}
              className="h-full w-full border-0 bg-zinc-900"
            />
          </div>
        </div>
      )}

      {kind === 'text' && (
        <div className="flex min-h-0 flex-1 flex-col">
          {textPreview?.truncated && (
            <div className="shrink-0 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs text-amber-200">
              Preview truncated to the first 64 KB of {formatBytes(textPreview.totalBytes)}.
            </div>
          )}
          <div className="min-h-0 flex-1 overflow-auto p-4">
            {loading ? (
              <div className="flex h-full items-center justify-center gap-2 text-xs text-zinc-400">
                <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
                <span>Loading preview...</span>
              </div>
            ) : error ? (
              <div className="flex h-full items-center justify-center">
                <FallbackMetadataCard
                  file={file}
                  onOpenFile={onOpenFile}
                  onRevealFile={onRevealFile}
                  message={`Could not load text preview: ${error}`}
                />
              </div>
            ) : (
              <pre className="whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-zinc-200">
                {textPreview?.content ?? ''}
              </pre>
            )}
          </div>
        </div>
      )}

      {kind === 'zip' && (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex shrink-0 items-center justify-between border-b border-zinc-800 bg-zinc-900/70 px-4 py-2.5 text-xs">
            <span className="flex items-center gap-2 font-medium text-zinc-200">
              <Archive className="h-4 w-4 text-sky-400" />
              ZIP Archive Contents
            </span>
            {zipPreview && (
              <span className="text-zinc-400 tabular-nums">
                {zipPreview.truncated
                  ? `Showing first ${zipPreview.entries.length} of ${zipPreview.totalEntries} entries (truncated)`
                  : `${zipPreview.totalEntries} ${zipPreview.totalEntries === 1 ? 'entry' : 'entries'}`}
              </span>
            )}
          </div>
          <div className="min-h-0 flex-1 overflow-auto">
            {loading ? (
              <div className="flex h-full items-center justify-center gap-2 text-xs text-zinc-400">
                <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
                <span>Reading archive index...</span>
              </div>
            ) : error ? (
              <div className="flex h-full items-center justify-center p-4">
                <FallbackMetadataCard
                  file={file}
                  onOpenFile={onOpenFile}
                  onRevealFile={onRevealFile}
                  message={`Could not read ZIP contents: ${error}`}
                />
              </div>
            ) : !zipPreview || zipPreview.entries.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-zinc-500">
                Archive is empty.
              </div>
            ) : (
              <ul className="divide-y divide-zinc-800/60">
                {zipPreview.entries.map((entry, idx) => (
                  <li
                    key={`${entry.name}-${idx}`}
                    className="flex items-center justify-between gap-3 px-4 py-2 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      {entry.isDir ? (
                        <Folder className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                      ) : (
                        <File className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                      )}
                      <span className="truncate font-mono text-zinc-200">{entry.name}</span>
                      {entry.isDir && (
                        <span className="shrink-0 rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-medium text-zinc-400">
                          DIR
                        </span>
                      )}
                    </div>
                    <span className="shrink-0 text-zinc-400 tabular-nums">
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
            onOpenFile={onOpenFile}
            onRevealFile={onRevealFile}
          />
        </div>
      )}
    </section>
  );
}
