import { useEffect } from 'react';
import { FolderOpen, Loader2, Trash2, X } from 'lucide-react';
import { QuickSweep } from './components/QuickSweep';
import { RapidTriage } from './components/RapidTriage';
import { TopBar } from './components/TopBar';
import { WelcomeSetup } from './components/WelcomeSetup';
import { isEditableTarget } from './hooks/useTriageShortcuts';
import { getFolderName } from './lib/format';
import * as tauri from './lib/tauri';
import { useSiftStore } from './store/useSiftStore';

function App() {
  const store = useSiftStore();

  // Global Ctrl+Z Undo and Alt+Left Back shortcuts (suppressed while typing in inputs).
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || store.showOnboarding) return;
      if (isEditableTarget(event.target)) return;
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey) {
        if (event.key.toLowerCase() === 'z') {
          if (store.undoStatus.count > 0 && !document.querySelector('[role="dialog"]')) {
            event.preventDefault();
            void store.undoLast();
          }
        }
      }
      if (event.altKey && !event.ctrlKey && !event.metaKey && event.key === 'ArrowLeft') {
        event.preventDefault();
        void store.goBack();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [store.undoLast, store.goBack, store.showOnboarding, store.undoStatus.count]);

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

  const handleOpenFile = (path: string) => {
    void tauri.openFile(path).catch((err: unknown) => {
      store.pushToast(err instanceof Error ? err.message : 'Could not open file.', 'error');
    });
  };

  const handleRevealFile = (path: string) => {
    void tauri.revealInExplorer(path).catch((err: unknown) => {
      store.pushToast(
        err instanceof Error ? err.message : 'Could not reveal file in Explorer.',
        'error',
      );
    });
  };

  const handleOpenRecycleBin = () => {
    void tauri.openRecycleBin().catch((err: unknown) => {
      store.pushToast(
        err instanceof Error ? err.message : 'Could not open Recycle Bin.',
        'error',
      );
    });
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

  if (!store.configLoaded) {
    return <div className="h-screen bg-[#141415]" />;
  }

  if (store.showOnboarding) {
    return (
      <WelcomeSetup
        defaultFolders={store.defaultFolders}
        isRevisit={store.config.onboardingCompleted}
        initialStep={store.onboardingStep}
        initialFolder={store.activeFolder}
        onTestFolderAccess={store.testFolderAccess}
        onPickFolder={() => store.pickFolder('Choose a folder to test')}
        onComplete={() => void store.completeOnboarding()}
        onClose={() => void store.completeOnboarding()}
      />
    );
  }

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#141415] text-[#ededed]">
      <TopBar
        activeFolder={store.activeFolder}
        defaultFolders={store.defaultFolders}
        config={store.config}
        viewMode={store.viewMode}
        remainingCount={store.remainingCount}
        activity={store.activity}
        onOpenRecycleBin={handleOpenRecycleBin}
        reclaimedBytes={store.reclaimedBytes}
        undoStatus={store.undoStatus}
        isScanning={store.isScanning}
        canGoBack={store.canGoBack}
        onGoBack={() => void store.goBack()}
        onOpenFolder={(path) => void store.openFolder(path)}
        onPickFolder={() => void handlePickFolder()}
        onRescan={() => void store.rescan()}
        onViewModeChange={handleViewModeChange}
        onUndo={() => void store.undoLast()}
        onUpdateSettings={(partial) => void store.updateSettings(partial)}
        onClearRecent={() => void store.clearRecentFolders()}
        onOpenSetup={() => store.reopenOnboarding(1)}
      />

      <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {showEmptyState ? (
          <div className="flex flex-1 flex-col items-center justify-center p-8">
            <div className="flex w-full max-w-md flex-col items-center rounded-2xl border border-white/[0.08] bg-[#19191b] p-8 text-center">
              <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-xl border border-white/[0.08] bg-[#141415] text-[#ededed]">
                <svg width="20" height="20" viewBox="0 0 16 16" fill="none">
                  <path
                    d="M2 3.5H14M4 8H12M6.5 12.5H9.5"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                  />
                </svg>
              </div>
              <h1 className="text-xl font-medium tracking-[-0.01em] text-[#ededed]">
                Inspect and sort a local folder
              </h1>
              <p className="mt-2 max-w-sm text-sm text-[#a1a1a6]">
                Preview files without leaving the list, move them with hotkeys, and send junk to
                the Recycle Bin. Nothing leaves your PC.
              </p>

              <button
                type="button"
                onClick={() => void handlePickFolder()}
                className="btn-primary mt-6 flex h-10 items-center gap-2 rounded-lg px-5 text-sm font-medium"
              >
                <FolderOpen className="h-4 w-4" strokeWidth={1.5} />
                Choose folder
              </button>

              {quickFolders.length > 0 && (
                <div className="mt-6 w-full border-t border-white/[0.08] pt-5">
                  <div className="mb-2.5 text-xs text-[#85858b]">Quick picks</div>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {quickFolders.map((item) => (
                      <button
                        key={item.path}
                        type="button"
                        onClick={() => void store.openFolder(item.path)}
                        className="rounded-lg border border-white/[0.08] bg-[#141415] px-3 py-1.5 text-xs font-medium text-[#ededed] transition-colors duration-150 hover:border-white/[0.16] hover:bg-[#232325]"
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {store.config.recentFolders.length > 0 && (
                <div className="mt-5 w-full border-t border-white/[0.08] pt-4 text-left">
                  <div className="mb-2 text-xs text-[#85858b]">Recent folders</div>
                  <div className="space-y-1">
                    {store.config.recentFolders.slice(0, 4).map((folder) => (
                      <button
                        key={folder}
                        type="button"
                        onClick={() => void store.openFolder(folder)}
                        className="flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors duration-150 hover:bg-[#232325]"
                      >
                        <span className="truncate font-medium text-[#ededed]">
                          {getFolderName(folder)}
                        </span>
                        <span className="font-mono-num truncate text-[11px] text-[#85858b]">
                          {folder}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : store.isScanning && !store.scanResult ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
            <Loader2 className="h-6 w-6 animate-spin text-[#e5a93c]" />
            <div className="text-sm font-medium text-[#ededed]">
              {store.scanProgress?.stage === 'sizing' ||
              store.scanProgress?.stage === 'partial_hash' ||
              store.scanProgress?.stage === 'full_hash'
                ? 'Checking duplicates'
                : 'Scanning folder'}
            </div>
            {store.scanProgress && store.scanProgress.current > 0 && (
              <div className="font-mono-num text-xs text-[#85858b]">
                {store.scanProgress.total > 0
                  ? `${store.scanProgress.current} / ${store.scanProgress.total}`
                  : `${store.scanProgress.current} files found`}
              </div>
            )}
            <button
              type="button"
              onClick={() => void store.cancelScan()}
              className="mt-1 rounded-lg border border-white/[0.08] bg-[#19191b] px-3 py-1.5 text-xs font-medium text-[#a1a1a6] hover:bg-[#232325] hover:text-[#ededed]"
            >
              Cancel
            </button>
          </div>
        ) : store.activeFolder && !store.scanResult && !store.isScanning ? (
          <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
            <div className="flex w-full max-w-sm flex-col items-center rounded-2xl border border-white/[0.08] bg-[#19191b] p-6">
              <h2 className="text-base font-medium text-[#ededed]">Scan didn&apos;t finish</h2>
              <p className="mt-1.5 text-xs text-[#94949b]">
                {getFolderName(store.activeFolder)} wasn&apos;t scanned. Retry or pick another folder.
              </p>
              <div className="mt-5 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void store.rescan()}
                  className="btn-primary rounded-lg px-4 py-2 text-xs font-medium"
                >
                  Retry scan
                </button>
                <button
                  type="button"
                  onClick={() => void handlePickFolder()}
                  className="rounded-lg border border-white/[0.08] bg-[#232325] px-4 py-2 text-xs font-medium text-[#ededed] hover:border-white/[0.16]"
                >
                  Choose folder
                </button>
              </div>
            </div>
          </div>
        ) : store.viewMode === 'rapidTriage' ? (
          <RapidTriage
            files={store.scanResult?.files ?? []}
            queue={store.triageQueue}
            currentIndex={store.triageIndex}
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
            onOpenFile={handleOpenFile}
            onRevealFile={handleRevealFile}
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
            onMoveSelected={(paths, destDir) => store.moveFiles(paths, destDir)}
            onTrashSelected={(paths) => store.trashFiles(paths)}
            onTrashEmptyFolders={(paths) => store.trashEmptyFolders(paths)}
            onTriageSelected={(paths) => store.startTriageWith(paths)}
            onOpenFile={handleOpenFile}
            onRevealFile={handleRevealFile}
            pinnedDestinations={store.config.pinnedDestinations}
            onPickMoveDestination={() => store.pickFolder('Move selected files to')}
            rules={store.config.rules}
            onAddRule={(rule) => store.addRule(rule)}
            onUpdateRule={(rule) => store.updateRule(rule)}
            onDeleteRule={(id) => store.deleteRule(id)}
          />
        )}
      </main>

      {/* Toast Notifications */}
      {store.toasts.length > 0 && (
        <div
          aria-live="polite"
          className="pointer-events-none fixed bottom-4 left-1/2 z-50 flex w-fit max-w-lg -translate-x-1/2 flex-col items-center gap-2 px-4"
        >
          {store.toasts.map((toast) => {
            const lowerMsg = toast.message.toLowerCase();
            const isTrashToast = lowerMsg.includes('recycle bin') && toast.variant !== 'error';
            const isSecurityToast =
              toast.variant === 'error' &&
              (lowerMsg.includes('antivirus') ||
                lowerMsg.includes('windows security') ||
                lowerMsg.includes('blocked'));
            const toneClass =
              toast.variant === 'error'
                ? 'border-[#e5484d]/35 bg-[#19191b] text-[#ededed]'
                : toast.variant === 'warning'
                  ? 'border-[#e5a93c]/35 bg-[#19191b] text-[#ededed]'
                  : toast.variant === 'success'
                    ? 'border-[#4cc38a]/30 bg-[#19191b] text-[#ededed]'
                    : 'border-white/[0.10] bg-[#19191b] text-[#ededed]';

            return (
              <div
                key={toast.id}
                role={toast.variant === 'error' ? 'alert' : undefined}
                className={`pointer-events-auto flex items-center gap-3 rounded-xl border px-3.5 py-2 text-xs shadow-2xl shadow-black/70 ${toneClass}`}
              >
                <span className="min-w-0 flex-1">{toast.message}</span>
                {isTrashToast && (
                  <button
                    type="button"
                    onClick={handleOpenRecycleBin}
                    className="flex shrink-0 items-center gap-1 font-medium text-[#e5a93c] hover:underline"
                  >
                    <Trash2 className="h-3 w-3" strokeWidth={1.5} />
                    Recycle Bin
                  </button>
                )}
                {isSecurityToast && (
                  <button
                    type="button"
                    onClick={() => {
                      store.dismissToast(toast.id);
                      store.reopenOnboarding(2);
                    }}
                    className="shrink-0 font-medium text-[#e5a93c] hover:underline"
                  >
                    How to fix
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Dismiss notification"
                  onClick={() => store.dismissToast(toast.id)}
                  className="shrink-0 rounded p-0.5 text-[#85858b] hover:bg-[#232325] hover:text-[#ededed]"
                >
                  <X className="h-3.5 w-3.5" strokeWidth={1.5} />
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
