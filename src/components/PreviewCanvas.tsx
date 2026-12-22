import { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ExternalLink,
  File,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderSearch,
  Loader2,
  Package,
  Presentation,
  Table2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { formatBytes, formatDate, isImageExtension } from '../lib/format';
import {
  getDocumentPreview,
  getEmbeddedImagePreview,
  getTextPreview,
  getZipPreview,
  toAssetUrl,
} from '../lib/tauri';
import type {
  DocumentPreview,
  EmbeddedImagePreview,
  ScannedFile,
  TextPreview,
  ZipPreview,
} from '../types/sift';
import { FontPreview } from './FontPreview';
import { PdfPreview } from './PdfPreview';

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

const VIDEO_EXTS = new Set(['mp4', 'webm', 'mov', 'mkv', 'm4v', 'ogv']);
const AUDIO_EXTS = new Set(['mp3', 'wav', 'ogg', 'flac', 'm4a', 'aac', 'opus', 'weba']);
const DOCUMENT_EXTS = new Set(['docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp', 'rtf', 'doc', 'xls', 'ppt']);
const EMBEDDED_IMAGE_EXTS = new Set(['psd', 'cr2', 'nef', 'arw', 'dng']);
const ZIP_EXTS = new Set([
  'zip',
  'tar',
  'tgz',
  'jar',
  'apk',
  'cbz',
  'xpi',
  'epub',
  'vsix',
  'whl',
  'nupkg',
  'crx',
  'mcpack',
  'mcworld',
]);
const FONT_EXTS = new Set(['ttf', 'otf', 'woff', 'woff2']);
const TEXT_EXTS = new Set([
  'txt',
  'md',
  'mdx',
  'rst',
  'adoc',
  'org',
  'tex',
  'bib',
  'eml',
  'ics',
  'vcf',
  'url',
  'json',
  'jsonl',
  'ndjson',
  'geojson',
  'csv',
  'tsv',
  'xml',
  'kml',
  'gpx',
  'yaml',
  'yml',
  'toml',
  'ini',
  'cfg',
  'conf',
  'env',
  'properties',
  'reg',
  'inf',
  'diff',
  'patch',
  'gitignore',
  'js',
  'ts',
  'tsx',
  'jsx',
  'py',
  'rs',
  'go',
  'java',
  'c',
  'cpp',
  'h',
  'hpp',
  'cs',
  'rb',
  'php',
  'swift',
  'kt',
  'lua',
  'dart',
  'scala',
  'zig',
  'nim',
  'ex',
  'exs',
  'erl',
  'clj',
  'groovy',
  'pl',
  'pm',
  'proto',
  'graphql',
  'gql',
  'prisma',
  'tf',
  'tfvars',
  'hcl',
  'nix',
  'cmake',
  'gradle',
  'vue',
  'svelte',
  'html',
  'css',
  'scss',
  'less',
  'log',
  'sql',
  'sh',
  'bash',
  'zsh',
  'fish',
  'ps1',
  'bat',
  'cmd',
  'awk',
  'srt',
  'vtt',
  'ass',
  'ssa',
  'nfo',
  'obj',
  'mtl',
  'gltf',
]);

export function isMediaExtension(ext: string): boolean {
  const lower = ext.toLowerCase();
  return VIDEO_EXTS.has(lower) || AUDIO_EXTS.has(lower);
}

export function getPreviewKind(ext: string, fileName?: string) {
  const lower = ext.toLowerCase();
  if (fileName && fileName.toLowerCase().endsWith('.tar.gz')) return 'zip' as const;
  if (isImageExtension(lower)) return 'image' as const;
  if (EMBEDDED_IMAGE_EXTS.has(lower)) return 'embeddedImage' as const;
  if (VIDEO_EXTS.has(lower)) return 'video' as const;
  if (AUDIO_EXTS.has(lower)) return 'audio' as const;
  if (lower === 'pdf' || lower === 'ai') return 'pdf' as const;
  if (DOCUMENT_EXTS.has(lower)) return 'document' as const;
  if (FONT_EXTS.has(lower)) return 'font' as const;
  if (TEXT_EXTS.has(lower)) return 'text' as const;
  if (ZIP_EXTS.has(lower)) return 'zip' as const;
  return 'metadata' as const;
}

function MarkdownBody({ content }: { content: string }) {
  const lines = content.split(/\r?\n/);
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (line.trim().startsWith('```')) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      i += 1;
      blocks.push(
        <pre
          key={`code-${i}`}
          className="font-mono-num overflow-x-auto rounded-lg border border-white/[0.08] bg-[#141415] p-3 text-xs text-[#ededed]/90"
        >
          {codeLines.join('\n')}
        </pre>,
      );
      continue;
    }

    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      const cls =
        level === 1
          ? 'text-lg font-semibold text-[#ededed] pt-2'
          : level === 2
            ? 'text-base font-medium text-[#ededed] pt-2'
            : 'text-sm font-medium text-[#ededed] pt-1';
      blocks.push(
        <div key={`h-${i}`} className={cls}>
          {heading[2]}
        </div>,
      );
      i += 1;
      continue;
    }

    if (/^[-*_]{3,}\s*$/.test(line.trim())) {
      blocks.push(<hr key={`hr-${i}`} className="border-white/[0.08]" />);
      i += 1;
      continue;
    }

    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*+]\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ul key={`ul-${i}`} className="list-disc space-y-1 pl-5 text-[13px] text-[#ededed]/90">
          {items.map((item, idx) => (
            <li key={idx}>{item}</li>
          ))}
        </ul>,
      );
      continue;
    }

    if (line.trim() === '') {
      i += 1;
      continue;
    }

    blocks.push(
      <p key={`p-${i}`} className="text-[13px] leading-relaxed text-[#ededed]/90">
        {line}
      </p>,
    );
    i += 1;
  }

  return <div className="mx-auto max-w-2xl space-y-2.5">{blocks}</div>;
}

function parseDelimitedRows(content: string, delimiter: ',' | '\t'): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;
  const maxRows = 100;

  for (let i = 0; i < content.length; i += 1) {
    const ch = content[i];
    if (inQuotes) {
      if (ch === '"') {
        if (content[i + 1] === '"') {
          currentField += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      currentRow.push(currentField.trim());
      currentField = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && content[i + 1] === '\n') i += 1;
      currentRow.push(currentField.trim());
      if (currentRow.some((c) => c.length > 0)) {
        rows.push(currentRow);
        if (rows.length >= maxRows) break;
      }
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  if (rows.length < maxRows && (currentField.length > 0 || currentRow.length > 0)) {
    currentRow.push(currentField.trim());
    if (currentRow.some((c) => c.length > 0)) rows.push(currentRow);
  }

  return rows;
}

function SpreadsheetTable({ rows }: { rows: string[][] }) {
  if (rows.length === 0) {
    return (
      <div className="flex h-full items-center justify-center text-xs text-[#85858b]">
        Sheet is empty
      </div>
    );
  }
  const [header, ...body] = rows;
  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <table className="w-full border-collapse text-left text-xs">
        <thead className="sticky top-0 z-10 bg-[#19191b]">
          <tr className="border-b border-white/[0.08]">
            {header.map((cell, idx) => (
              <th
                key={idx}
                className="max-w-[220px] truncate border-r border-white/[0.05] px-3 py-2 font-medium text-[#ededed] last:border-r-0"
              >
                {cell || `Col ${idx + 1}`}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-white/[0.05]">
          {body.map((row, rIdx) => (
            <tr key={rIdx} className="hover:bg-[#19191b]/70">
              {header.map((_, cIdx) => (
                <td
                  key={cIdx}
                  className="max-w-[220px] truncate border-r border-white/[0.04] px-3 py-1.5 font-mono text-[11.5px] text-[#a1a1a6] last:border-r-0"
                >
                  {row[cIdx] ?? ''}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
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
  const kind = getPreviewKind(file.extension, file.name);
  const extLower = file.extension.toLowerCase();
  const isDelimited = extLower === 'csv' || extLower === 'tsv';
  const isMarkdown = extLower === 'md' || extLower === 'mdx';

  const [zoomed, setZoomed] = useState(false);
  const [imgError, setImgError] = useState(false);
  const [textPreview, setTextPreview] = useState<TextPreview | null>(null);
  const [zipPreview, setZipPreview] = useState<ZipPreview | null>(null);
  const [docPreview, setDocPreview] = useState<DocumentPreview | null>(null);
  const [embeddedPreview, setEmbeddedPreview] = useState<EmbeddedImagePreview | null>(null);
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);
  const [rawDelimited, setRawDelimited] = useState(false);
  const [rawMarkdown, setRawMarkdown] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setZoomed(false);
    setImgError(false);
    setTextPreview(null);
    setZipPreview(null);
    setDocPreview(null);
    setEmbeddedPreview(null);
    setActiveSheetIdx(0);
    setRawDelimited(false);
    setRawMarkdown(false);
    setError(null);
    onMediaMetadata?.({});

    if (kind !== 'text' && kind !== 'zip' && kind !== 'document' && kind !== 'embeddedImage') {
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
    } else if (kind === 'zip') {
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
    } else if (kind === 'embeddedImage') {
      getEmbeddedImagePreview(file.path)
        .then((data) => {
          if (!cancelled) {
            setEmbeddedPreview(data);
            if (data.width && data.height) {
              onMediaMetadata?.({ width: data.width, height: data.height });
            }
          }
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
      getDocumentPreview(file.path)
        .then((data) => {
          if (!cancelled) setDocPreview(data);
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

  const delimitedRows = useMemo(() => {
    if (!isDelimited || !textPreview?.content) return [];
    return parseDelimitedRows(textPreview.content, extLower === 'tsv' ? '\t' : ',');
  }, [isDelimited, textPreview?.content, extLower]);

  const assetUrl = toAssetUrl(file.path);

  return (
    <section
      aria-label="File preview"
      className={`relative flex min-h-0 flex-1 flex-col overflow-hidden bg-[#0f0f10] ${
        compact ? '' : 'rounded-xl border border-white/[0.08]'
      }`}
    >
      {kind === 'image' && (
        imgError ? (
          <div className="flex min-h-0 flex-1 items-center justify-center p-6">
            <FallbackMetadataCard
              file={file}
              compact={compact}
              onOpenFile={onOpenFile}
              onRevealFile={onRevealFile}
              message="Could not decode this image for inline preview"
            />
          </div>
        ) : (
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
              onError={() => setImgError(true)}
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
        )
      )}

      {kind === 'embeddedImage' && (
        <div className="flex min-h-0 flex-1 flex-col">
          {embeddedPreview?.note && (
            <div className="flex shrink-0 items-center justify-between border-b border-white/[0.08] bg-[#141415] px-4 py-1.5 text-xs text-[#a1a1a6]">
              <span>{embeddedPreview.note}</span>
              <button
                type="button"
                onClick={() => onOpenFile(file.path)}
                className="flex items-center gap-1.5 rounded-md border border-white/[0.08] bg-[#19191b] px-2 py-0.5 text-[11px] font-medium text-[#ededed] hover:bg-[#232325]"
              >
                <ExternalLink className="h-3 w-3 text-[#a1a1a6]" strokeWidth={1.5} />
                Open in app
              </button>
            </div>
          )}
          {loading ? (
            <div className="flex min-h-0 flex-1 items-center justify-center gap-2 text-xs text-[#85858b]">
              <Loader2 className="h-4 w-4 animate-spin text-[#a1a1a6]" />
              <span>Extracting embedded preview</span>
            </div>
          ) : error || !embeddedPreview ? (
            <div className="flex min-h-0 flex-1 items-center justify-center p-6">
              <FallbackMetadataCard
                file={file}
                compact={compact}
                onOpenFile={onOpenFile}
                onRevealFile={onRevealFile}
                message={error ?? 'No embedded preview available'}
              />
            </div>
          ) : (
            <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-auto p-4">
              <img
                src={embeddedPreview.dataUrl}
                alt={file.name}
                onClick={() => setZoomed((z) => !z)}
                className={
                  zoomed
                    ? 'max-w-none cursor-zoom-out rounded-lg'
                    : 'max-h-full max-w-full cursor-zoom-in rounded-lg object-contain'
                }
              />
            </div>
          )}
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
        <PdfPreview
          assetUrl={assetUrl}
          fileName={file.name}
          filePath={file.path}
          compact={compact}
          onOpenFile={onOpenFile}
        />
      )}

      {kind === 'font' && (
        <FontPreview
          assetUrl={assetUrl}
          fileName={file.name}
          extension={file.extension}
        />
      )}

      {kind === 'document' && (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.08] bg-[#141415] px-4 py-2 text-xs">
            <span className="flex min-w-0 items-center gap-2 font-medium text-[#ededed]">
              {extLower === 'xlsx' || extLower === 'xls' ? (
                <FileSpreadsheet className="h-3.5 w-3.5 shrink-0 text-[#85858b]" strokeWidth={1.5} />
              ) : extLower === 'pptx' || extLower === 'ppt' ? (
                <Presentation className="h-3.5 w-3.5 shrink-0 text-[#85858b]" strokeWidth={1.5} />
              ) : (
                <FileText className="h-3.5 w-3.5 shrink-0 text-[#85858b]" strokeWidth={1.5} />
              )}
              <span className="truncate">{file.name}</span>
              <span className="font-mono-num shrink-0 rounded bg-[#232325] px-1.5 py-0.5 text-[10px] uppercase text-[#a1a1a6]">
                .{extLower}
              </span>
            </span>
            <button
              type="button"
              onClick={() => onOpenFile(file.path)}
              className="flex shrink-0 items-center gap-1.5 rounded-md border border-white/[0.08] bg-[#19191b] px-2.5 py-1 text-xs font-medium text-[#ededed] hover:bg-[#232325]"
            >
              <ExternalLink className="h-3.5 w-3.5 text-[#a1a1a6]" strokeWidth={1.5} />
              Open in app
            </button>
          </div>

          {docPreview?.note && (
            <div className="shrink-0 border-b border-white/[0.08] bg-[#19191b] px-4 py-1.5 text-[11px] text-[#e5a93c]">
              {docPreview.note}
            </div>
          )}

          {loading ? (
            <div className="flex min-h-0 flex-1 items-center justify-center gap-2 text-xs text-[#85858b]">
              <Loader2 className="h-4 w-4 animate-spin text-[#a1a1a6]" />
              <span>Extracting document preview</span>
            </div>
          ) : error ? (
            <div className="flex min-h-0 flex-1 items-center justify-center p-4">
              <FallbackMetadataCard
                file={file}
                compact={compact}
                onOpenFile={onOpenFile}
                onRevealFile={onRevealFile}
                message={`Could not preview document: ${error}`}
              />
            </div>
          ) : docPreview?.sheets ? (
            <div className="flex min-h-0 flex-1 flex-col">
              {docPreview.sheets.length > 1 && (
                <div className="flex shrink-0 items-center gap-1 border-b border-white/[0.08] bg-[#141415] px-3 py-1.5">
                  {docPreview.sheets.map((sheet, idx) => (
                    <button
                      key={`${sheet.name}-${idx}`}
                      type="button"
                      onClick={() => setActiveSheetIdx(idx)}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                        activeSheetIdx === idx
                          ? 'active-surface text-[#ededed]'
                          : 'text-[#85858b] hover:text-[#a1a1a6]'
                      }`}
                    >
                      {sheet.name}
                    </button>
                  ))}
                </div>
              )}
              <SpreadsheetTable rows={docPreview.sheets[activeSheetIdx]?.rows ?? []} />
            </div>
          ) : docPreview?.slides ? (
            <div className="min-h-0 flex-1 space-y-3 overflow-auto p-4">
              {docPreview.slides.length === 0 ? (
                <div className="flex h-full items-center justify-center text-xs text-[#85858b]">
                  No text found in slides
                </div>
              ) : (
                docPreview.slides.map((slide) => (
                  <div
                    key={slide.index}
                    className="rounded-xl border border-white/[0.08] bg-[#19191b] p-4"
                  >
                    <div className="font-mono-num mb-2 text-[11px] text-[#85858b]">
                      Slide {slide.index}
                    </div>
                    {slide.lines.length === 0 ? (
                      <div className="text-xs italic text-[#85858b]">(Visual-only slide)</div>
                    ) : (
                      <div className="space-y-1.5 text-xs leading-relaxed text-[#ededed]/90">
                        {slide.lines.map((line, lIdx) => (
                          <p key={lIdx} className={lIdx === 0 ? 'text-sm font-medium text-[#ededed]' : ''}>
                            {line}
                          </p>
                        ))}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          ) : (
            <div className="min-h-0 flex-1 overflow-auto p-5">
              {docPreview?.text ? (
                <div className="mx-auto max-w-2xl whitespace-pre-wrap break-words text-[13px] leading-relaxed text-[#ededed]/90">
                  {docPreview.text}
                </div>
              ) : (
                <div className="flex h-full items-center justify-center text-xs text-[#85858b]">
                  No readable text found in this document
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {kind === 'text' && (
        <div className="flex min-h-0 flex-1 flex-col">
          {isDelimited && textPreview && delimitedRows.length > 0 && (
            <div className="flex shrink-0 items-center justify-between border-b border-white/[0.08] bg-[#141415] px-4 py-1.5 text-xs">
              <span className="flex items-center gap-1.5 text-[#a1a1a6]">
                <Table2 className="h-3.5 w-3.5 text-[#85858b]" strokeWidth={1.5} />
                {delimitedRows.length} rows previewed
              </span>
              <button
                type="button"
                onClick={() => setRawDelimited((v) => !v)}
                className="rounded-md border border-white/[0.08] bg-[#19191b] px-2 py-0.5 text-[11px] font-medium text-[#ededed] hover:bg-[#232325]"
              >
                {rawDelimited ? 'Table view' : 'Raw text'}
              </button>
            </div>
          )}
          {isMarkdown && textPreview && (
            <div className="flex shrink-0 items-center justify-between border-b border-white/[0.08] bg-[#141415] px-4 py-1.5 text-xs">
              <span className="text-[#a1a1a6]">Markdown · {file.name}</span>
              <button
                type="button"
                onClick={() => setRawMarkdown((v) => !v)}
                className="rounded-md border border-white/[0.08] bg-[#19191b] px-2 py-0.5 text-[11px] font-medium text-[#ededed] hover:bg-[#232325]"
              >
                {rawMarkdown ? 'Rendered' : 'Raw text'}
              </button>
            </div>
          )}
          {textPreview?.truncated && (
            <div className="shrink-0 border-b border-white/[0.08] bg-[#19191b] px-4 py-2 text-xs text-[#e5a93c]">
              Preview truncated to first 64 KB of {formatBytes(textPreview.totalBytes)}
            </div>
          )}
          {loading ? (
            <div className="flex min-h-0 flex-1 items-center justify-center gap-2 text-xs text-[#85858b]">
              <Loader2 className="h-4 w-4 animate-spin text-[#a1a1a6]" />
              <span>Loading preview</span>
            </div>
          ) : error ? (
            <div className="flex min-h-0 flex-1 items-center justify-center p-4">
              <FallbackMetadataCard
                file={file}
                compact={compact}
                onOpenFile={onOpenFile}
                onRevealFile={onRevealFile}
                message={`Could not load text preview: ${error}`}
              />
            </div>
          ) : isDelimited && !rawDelimited && delimitedRows.length > 0 ? (
            <SpreadsheetTable rows={delimitedRows} />
          ) : isMarkdown && !rawMarkdown && textPreview ? (
            <div className="min-h-0 flex-1 overflow-auto p-5">
              <MarkdownBody content={textPreview.content} />
            </div>
          ) : (
            <div className="min-h-0 flex-1 overflow-auto p-4">
              <pre className="font-mono-num whitespace-pre-wrap break-words text-xs leading-relaxed text-[#ededed]/90">
                {textPreview?.content ?? ''}
              </pre>
            </div>
          )}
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
                  message={`Could not read archive contents: ${error}`}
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
