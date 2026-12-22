import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { open } from '@tauri-apps/plugin-dialog';
import type {
  AccessCheckResult,
  AppConfig,
  DefaultFolders,
  DocumentPreview,
  EmbeddedImagePreview,
  FileOpResult,
  ScanOptions,
  ScanProgress,
  ScanResult,
  TextPreview,
  TrashResult,
  UndoItem,
  UndoOutcome,
  UndoStatus,
  ZipPreview,
} from '../types/sift';

export function getConfig(): Promise<AppConfig> {
  return invoke<AppConfig>('get_config');
}

export function updateConfig(config: AppConfig): Promise<void> {
  return invoke<void>('update_config', { config });
}

export function getDefaultFolders(): Promise<DefaultFolders> {
  return invoke<DefaultFolders>('get_default_folders');
}

export function startScan(folderPath: string, options: ScanOptions): Promise<ScanResult> {
  return invoke<ScanResult>('start_scan', { folderPath, options });
}

export function cancelScan(): Promise<void> {
  return invoke<void>('cancel_scan');
}

export function onScanProgress(
  handler: (progress: ScanProgress) => void,
): Promise<UnlistenFn> {
  return listen<ScanProgress>('scan:progress', (event) => {
    handler(event.payload);
  });
}

export function getTextPreview(path: string): Promise<TextPreview> {
  return invoke<TextPreview>('get_text_preview', { path });
}

export function getZipPreview(path: string): Promise<ZipPreview> {
  return invoke<ZipPreview>('get_zip_preview', { path });
}

export function getDocumentPreview(path: string): Promise<DocumentPreview> {
  return invoke<DocumentPreview>('get_document_preview', { path });
}

export function getEmbeddedImagePreview(path: string): Promise<EmbeddedImagePreview> {
  return invoke<EmbeddedImagePreview>('get_embedded_image_preview', { path });
}

export function moveFiles(
  sources: string[],
  destDir: string,
  rootFolder: string,
): Promise<FileOpResult> {
  return invoke<FileOpResult>('move_files', { sources, destDir, rootFolder });
}

export function renameFile(
  src: string,
  newName: string,
  rootFolder: string,
): Promise<[UndoItem, UndoStatus]> {
  return invoke<[UndoItem, UndoStatus]>('rename_file', { src, newName, rootFolder });
}

export function trashFiles(sources: string[], emptyFolderSkipJunk?: boolean): Promise<TrashResult> {
  return invoke<TrashResult>('trash_files', { sources, emptyFolderSkipJunk });
}

export function undoLast(): Promise<UndoOutcome> {
  return invoke<UndoOutcome>('undo_last');
}

export function getUndoStatus(): Promise<UndoStatus> {
  return invoke<UndoStatus>('get_undo_status');
}

export function openFile(path: string): Promise<void> {
  return invoke<void>('open_file', { path });
}

export function revealInExplorer(path: string): Promise<void> {
  return invoke<void>('reveal_in_explorer', { path });
}

export function openRecycleBin(): Promise<void> {
  return invoke<void>('open_recycle_bin');
}

export function testFolderAccess(folderPath: string): Promise<AccessCheckResult> {
  return invoke<AccessCheckResult>('test_folder_access', { folderPath });
}

export async function pickFolderDialog(title = 'Choose a folder'): Promise<string | null> {
  const selected = await open({ directory: true, multiple: false, title });
  if (typeof selected === 'string') return selected;
  return null;
}

export function toAssetUrl(path: string): string {
  return convertFileSrc(path);
}
