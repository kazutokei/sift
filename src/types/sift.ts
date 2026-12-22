export type FileCategory =
  | 'installers'
  | 'archives'
  | 'mediaAssets'
  | 'documents'
  | 'other';

export interface ScannedFile {
  path: string;
  name: string;
  extension: string;
  sizeBytes: number;
  modifiedMs: number;
  createdMs: number;
  category: FileCategory;
  isLarge: boolean;
  isStale: boolean;
}

export interface ScanOptions {
  includeSubfolders: boolean;
  skipSystemJunk: boolean;
  largeFileThresholdBytes: number;
  staleDaysThreshold: number;
}

export interface EmptyFolder {
  path: string;
  name: string;
  modifiedMs: number;
}

export type RuleAction =
  | { type: 'moveTo'; destDir: string }
  | { type: 'trash' };

export interface SortRule {
  id: string;
  name: string;
  enabled: boolean;
  matchExtensions: string[];
  matchNameContains: string | null;
  matchCategory: FileCategory | null;
  minSizeBytes: number | null;
  minAgeDays: number | null;
  action: RuleAction;
}

export interface BucketSummary {
  category: FileCategory;
  count: number;
  totalBytes: number;
}

export interface DuplicateGroup {
  hash: string;
  sizeBytes: number;
  files: ScannedFile[];
  reclaimableBytes: number;
}

export interface ScanResult {
  rootPath: string;
  files: ScannedFile[];
  bucketSummaries: BucketSummary[];
  largeCount: number;
  largeBytes: number;
  staleCount: number;
  staleBytes: number;
  emptyFolders: EmptyFolder[];
  duplicates: DuplicateGroup[];
  duplicateReclaimableBytes: number;
  skippedErrors: number;
}

export interface ScanProgress {
  stage: string;
  current: number;
  total: number;
}

export interface PinnedDestination {
  id: string;
  label: string;
  path: string;
}

export interface AppConfig {
  pinnedDestinations: PinnedDestination[];
  recentFolders: string[];
  largeFileThresholdBytes: number;
  includeSubfolders: boolean;
  skipSystemJunk: boolean;
  staleDaysThreshold: number;
  rules: SortRule[];
  onboardingCompleted: boolean;
}

export interface AccessCheckResult {
  ok: boolean;
  exePath: string;
  blockedBySecurity: boolean;
  message: string;
}

export interface DefaultFolders {
  downloads: string | null;
  desktop: string | null;
  documents: string | null;
}

export interface TextPreview {
  content: string;
  truncated: boolean;
  totalBytes: number;
}

export interface ZipEntryInfo {
  name: string;
  uncompressedBytes: number;
  isDir: boolean;
}

export interface ZipPreview {
  entries: ZipEntryInfo[];
  totalEntries: number;
  truncated: boolean;
}

export interface SlidePreview {
  index: number;
  lines: string[];
}

export interface SheetPreview {
  name: string;
  rows: string[][];
  truncated: boolean;
}

export interface DocumentPreview {
  format: string;
  text: string | null;
  slides: SlidePreview[] | null;
  sheets: SheetPreview[] | null;
  truncated: boolean;
  note: string | null;
}

export interface EmbeddedImagePreview {
  dataUrl: string;
  width: number | null;
  height: number | null;
  note: string | null;
}

export type UndoKind = 'move' | 'rename';

export interface UndoItem {
  originalPath: string;
  currentPath: string;
  rootFolder: string;
}

export interface UndoStatus {
  count: number;
  latestLabel: string | null;
}

export interface UndoOutcome {
  kind: UndoKind;
  restored: UndoItem[];
  failed: FileOpError[];
  undoStatus: UndoStatus;
}

export interface FileOpError {
  path: string;
  message: string;
  notFound: boolean;
}

export interface FileOpResult {
  succeeded: UndoItem[];
  skippedSameFolder: string[];
  failed: FileOpError[];
  undoStatus: UndoStatus;
}

export interface TrashResult {
  trashed: string[];
  reclaimedBytes: number;
  failed: FileOpError[];
}

export type ViewMode = 'quickSweep' | 'rapidTriage';

export type BucketFilter =
  | 'all'
  | 'duplicates'
  | 'large'
  | 'stale'
  | 'emptyFolders'
  | 'rules'
  | FileCategory;

export type SortKey = 'newest' | 'oldest' | 'largest' | 'name';

export interface ToastItem {
  id: string;
  message: string;
  variant: 'info' | 'success' | 'warning' | 'error';
}
