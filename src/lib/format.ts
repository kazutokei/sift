import type { BucketFilter, FileCategory } from '../types/sift';

const BYTE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB'] as const;

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < BYTE_UNITS.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  const decimals = unitIndex === 0 ? 0 : value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toFixed(decimals)} ${BYTE_UNITS[unitIndex]}`;
}

// Reuse locale formatters as the virtual list scrolls.
const dateOptions: Intl.DateTimeFormatOptions = {
  month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
};
const shortDate = new Intl.DateTimeFormat(undefined, dateOptions);
const fullDate = new Intl.DateTimeFormat(undefined, { ...dateOptions, year: 'numeric' });

export function formatDate(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return 'Unknown';
  const date = new Date(ms);
  const now = new Date();
  const sameYear = date.getFullYear() === now.getFullYear();
  return (sameYear ? shortDate : fullDate).format(date);
}

export function getFolderName(path: string): string {
  const cleaned = path.replace(/[\\/]+$/, '');
  if (!cleaned) return path;
  const parts = cleaned.split(/[\\/]/);
  return parts[parts.length - 1] || cleaned;
}

export function getParentDir(path: string): string {
  const cleaned = path.replace(/[\\/]+$/, '');
  const idx = Math.max(cleaned.lastIndexOf('\\'), cleaned.lastIndexOf('/'));
  if (idx <= 0) return cleaned;
  return cleaned.slice(0, idx);
}

export function getRelativeSubfolder(filePath: string, rootPath: string): string | null {
  const parent = getParentDir(filePath);
  const normParent = normalizeFolderKey(parent);
  const normRoot = normalizeFolderKey(rootPath);
  if (normParent === normRoot) return null;
  if (normParent.startsWith(`${normRoot}\\`) || normParent.startsWith(`${normRoot}/`)) {
    const trimmed = parent.slice(rootPath.replace(/[\\/]+$/, '').length).replace(/^[\\/]+/, '');
    return trimmed || null;
  }
  return parent;
}

export function normalizeFolderKey(path: string): string {
  return path.replace(/[\\/]+$/, '').toLowerCase();
}

export const IMAGE_EXTENSIONS = new Set([
  'png',
  'jpg',
  'jpeg',
  'jfif',
  'jpe',
  'webp',
  'gif',
  'bmp',
  'ico',
  'cur',
  'svg',
  'avif',
  'apng',
  'heic',
  'heif',
]);

export function isImageExtension(ext: string): boolean {
  return IMAGE_EXTENSIONS.has(ext.toLowerCase());
}

export const CATEGORY_LABELS: Record<FileCategory, string> = {
  installers: 'Installers',
  archives: 'Archives',
  mediaAssets: 'Media & assets',
  documents: 'Documents',
  other: 'Other',
};

export const BUCKET_LABELS: Record<BucketFilter, string> = {
  all: 'All files',
  duplicates: 'Exact duplicates',
  large: 'Large files',
  stale: 'Old files',
  emptyFolders: 'Empty folders',
  rules: 'Smart rules',
  installers: 'Installers',
  archives: 'Archives',
  mediaAssets: 'Media & assets',
  documents: 'Documents',
  other: 'Other',
};
