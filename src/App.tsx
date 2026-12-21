import { useEffect } from 'react';
import { FolderOpen, Layers, Loader2, Trash2, X } from 'lucide-react';
import { QuickSweep } from './components/QuickSweep';
import { RapidTriage } from './components/RapidTriage';
import { TopBar } from './components/TopBar';
import { isEditableTarget } from './hooks/useTriageShortcuts';
import { getFolderName } from './lib/format';
import * as tauri from './lib/tauri';
import { useSiftStore } from './store/useSiftStore';

function App() {
  const store = useSiftStore();

  // Global Ctrl+Z Undo (suppressed while typing in inputs).
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (isEditableTarget(event.target)) return;
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey) {
        if (event.key.toLowerCase() === 'z') {
          event.preventDefault();
          void store.undoLast();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [store.undoLast]);

  const handlePickFolder = async () => {
    const picked = await store.pickFolder('Choose a folder to clean');
    if (picked) {
      await store.openFolder(picked);
    }
  };

  const handleAddDestination = async () => {
    const picked = await store.pickFolder('Pin destination folder');
    if (picked) {
      await store.addPinnedDestination(picked);
    }
  };

  const handleViewModeChange = (mode: 'quickSweep' | 'rapidTriage') => {
    if (mode === 'rapidTriage' && store.triageQueue.length === 0 && store.scanResult) {
      const remaining = store.scanResult.files
        .filter((f) => !store.keptPaths.has(f.path))
        .map((f) => f.path);
      if (remaining.length > 0) {
        store.startTriageWith(remaining);
        return;
      }
    }
    store.setViewMode(mode);
  };

  const quickFolders = [
    { label: 'Downloads', path: store.defaultFolders.downloads },
    { label: 'Desktop', path: store.defaultFolders.desktop },
    { label: 'Documents', path: store.defaultFolders.documents },
  ].filter((item): item is { label: string; path: string } => Boolean(item.path));

  const showEmptyState = !store.activeFolder && !store.scanResult && !store.isScanning;

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-zinc-950 text-zinc-100">
      <TopBar
        activeFolder={store.activeFolder}
        defaultFolders={store.defaultFolders}
        config={store.config}
        viewMode={store.viewMode}
        remainingCount={store.remainingCount}
        reclaimedBytes={store.reclaimedBytes}
        undoStatus={store.undoStatus}
        isScanning={store.isScanning}
        onOpenFolder={(path) => void store.openFolder(path)}
        onPickFolder={() => void handlePickFolder()}
        onRescan={() => void store.rescan()}
        onViewModeChange={handleViewModeChange}
        onUndo={() => void store.undoLast()}
        onUpdateSettings={(partial) => void store.updateSettings(partial)}
      />

      <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {showEmptyState ? (
          <div className="flex flex-1 flex-col items-center justify-center p-8">
            <div className="flex w-full max-w-lg flex-col items-center rounded-2xl border border-zinc-800/90 bg-zinc-900/50 p-10 text-center shadow-2xl shadow-black/50">
              <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-500/15 text-indigo-400">
                <Layers className="h-7 w-7" />
              </div>
              <h1 className="text-xl font-semibold tracking-tight text-zinc-100">
                Clean a folder in minutes
              </h1>
              <p className="mt-2 max-w-sm text-sm text-zinc-400">
                Sift scans locally with zero uploads, sends deletions to the Recycle Bin, and lets
                you triage with keyboard shortcuts.
              </p>

              <button
                type="button"
                onClick={() => void handlePickFolder()}
                className="mt-6 flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-indigo-500"
              >
                <FolderOpen className="h-4 w-4" />
                Choose Folder
              </button>

              {quickFolders.length > 0 && (
                <div className="mt-6 w-full border-t border-zinc-800 pt-5">
                  <div className="mb-2.5 text-xs font-medium text-zinc-500">Quick picks</div>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {quickFolders.map((item) => (
                      <button
                        key={item.path}
                        type="button"
                        onClick={() => void store.openFolder(item.path)}
                        className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-700 hover:bg-zinc-800"
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {store.config.recentFolders.length > 0 && (
                <div className="mt-5 w-full border-t border-zinc-800 pt-4 text-left">
                  <div className="mb-2 text-xs font-medium text-zinc-500">Recent folders</div>
                  <div className="space-y-1">
                    {store.config.recentFolders.slice(0, 4).map((folder) => (
                      <button
                        key={folder}
                        type="button"
                        onClick={() => void store.openFolder(folder)}
                        className="flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-zinc-800/80"
                      >
                        <span className="truncate font-medium text-zinc-200">
                          {getFolderName(folder)}
                        </span>
                        <span className="truncate text-[11px] text-zinc-500">{folder}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : store.isScanning && !store.scanResult ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
            <Loader2 className="h-7 w-7 animate-spin text-indigo-400" />
            <div className="text-sm font-medium text-zinc-200">
              {store.scanProgress?.stage === 'sizing' ||
              store.scanProgress?.stage === 'partial_hash' ||
              store.scanProgress?.stage === 'full_hash'
                ? 'Checking duplicates...'
                : 'Scanning folder...'}
            </div>
            {store.scanProgress && store.scanProgress.current > 0 && (
              <div className="text-xs text-zinc-500 tabular-nums">
                {store.scanProgress.total > 0
                  ? `${store.scanProgress.current} / ${store.scanProgress.total}`
                  : `${store.scanProgress.current} files found`}
              </div>
            )}
            <button
              type="button"
              onClick={() => void store.cancelScan()}
              className="mt-1 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
            >
              Cancel
            </button>
          </div>
        ) : store.viewMode === 'rapidTriage' ? (
          <RapidTriage
            files={store.scanResult?.files ?? []}
            queue={store.triageQueue}
            currentIndex={store.triageIndex}
            keptPaths={store.keptPaths}
            pinnedDestinations={store.config.pinnedDestinations}
            onKeep={(path) => store.keepFiles([path])}
            onSkip={(path) => store.skipCurrent(path)}
            onPrev={store.prevTriageItem}
            onNext={store.nextTriageItem}
            onMove={(path, destDir) => store.moveFiles([path], destDir)}
            onTrash={(path) => store.trashFiles([path])}
            onRename={(path, newName) => store.renameFile(path, newName)}
            onAddDestination={() => void handleAddDestination()}
            onRemoveDestination={(id) => void store.removePinnedDestination(id)}
            onReorderDestinations={(ordered) => void store.reorderPinnedDestinations(ordered)}
            onOpenFile={(path) => void tauri.openFile(path)}
            onRevealFile={(path) => void tauri.revealInExplorer(path)}
            onBackToSweep={() => store.setViewMode('quickSweep')}
          />
        ) : (
          <QuickSweep
            scanResult={store.scanResult}
            activeBucket={store.activeBucket}
            onBucketChange={store.setActiveBucket}
            keptPaths={store.keptPaths}
            isScanning={store.isScanning}
            scanProgress={store.scanProgress}
            onCancelScan={() => void store.cancelScan()}
            onMoveSelected={(paths, destDir) => void store.moveFiles(paths, destDir)}
            onTrashSelected={(paths) => void store.trashFiles(paths)}
            onTriageSelected={(paths) => store.startTriageWith(paths)}
            onOpenFile={(path) => void tauri.openFile(path)}
            onRevealFile={(path) => void tauri.revealInExplorer(path)}
            pinnedDestinations={store.config.pinnedDestinations}
            onPickMoveDestination={() => store.pickFolder('Move selected files to...')}
          />
        )}
      </main>

      {/* Toast Notifications */}
      {store.toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed bottom-4 right-4 z-50 flex w-full max-w-sm flex-col gap-2"
        >
          {store.toasts.map((toast) => {
            const isTrashToast = toast.message.toLowerCase().includes('recycle bin');
            const toneClass =
              toast.variant === 'error'
                ? 'border-rose-500/40 bg-zinc-900 text-rose-200'
                : toast.variant === 'warning'
                  ? 'border-amber-500/40 bg-zinc-900 text-amber-200'
                  : toast.variant === 'success'
                    ? 'border-emerald-500/40 bg-zinc-900 text-zinc-100'
                    : 'border-zinc-700 bg-zinc-900 text-zinc-200';

            return (
              <div
                key={toast.id}
                className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs shadow-2xl shadow-black/70 ${toneClass}`}
              >
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <span>{toast.message}</span>
                  {isTrashToast && (
                    <button
                      type="button"
                      onClick={() => void tauri.openRecycleBin()}
                      className="flex w-fit items-center gap-1 font-medium text-indigo-400 hover:text-indigo-300"
                    >
                      <Trash2 className="h-3 w-3" />
                      Open Recycle Bin
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  aria-label="Dismiss notification"
                  onClick={() => store.dismissToast(toast.id)}
                  className="shrink-0 rounded p-0.5 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default App;
