import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  FolderOpen,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import { getFolderName } from '../lib/format';
import type { AccessCheckResult, DefaultFolders } from '../types/sift';

interface WelcomeSetupProps {
  defaultFolders: DefaultFolders;
  isRevisit: boolean;
  initialStep?: 1 | 2;
  initialFolder?: string | null;
  onTestFolderAccess: (folderPath: string) => Promise<AccessCheckResult>;
  onPickFolder: () => Promise<string | null>;
  onComplete: () => Promise<void> | void;
  onClose?: () => void;
}

export function WelcomeSetup({
  defaultFolders,
  isRevisit,
  initialStep = 1,
  initialFolder,
  onTestFolderAccess,
  onPickFolder,
  onComplete,
  onClose,
}: WelcomeSetupProps) {
  const [step, setStep] = useState<1 | 2>(initialStep);
  const [docTab, setDocTab] = useState<'privacy' | 'terms'>('privacy');
  const [avTab, setAvTab] = useState<'avast' | 'defender'>('avast');
  const [accepted, setAccepted] = useState(isRevisit || initialStep === 2);
  const [testFolder, setTestFolder] = useState(
    initialFolder ?? defaultFolders.downloads ?? defaultFolders.desktop ?? defaultFolders.documents ?? '',
  );
  const [testing, setTesting] = useState(false);
  const [checkResult, setCheckResult] = useState<AccessCheckResult | null>(null);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!testFolder) {
      const fallback =
        defaultFolders.downloads ?? defaultFolders.desktop ?? defaultFolders.documents ?? '';
      if (fallback) setTestFolder(fallback);
    }
  }, [defaultFolders, testFolder]);

  const handleBrowse = async () => {
    const picked = await onPickFolder();
    if (picked) {
      setTestFolder(picked);
      setCheckResult(null);
    }
  };

  const handleTest = async () => {
    if (!testFolder.trim() || testing) return;
    setTesting(true);
    setCheckResult(null);
    try {
      const res = await onTestFolderAccess(testFolder.trim());
      setCheckResult(res);
    } finally {
      setTesting(false);
    }
  };

  const handleCopyExe = async () => {
    if (!checkResult?.exePath) return;
    try {
      await navigator.clipboard.writeText(checkResult.exePath);
      setCopied(true);
      if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be unavailable in restricted contexts.
    }
  };

  const steps: { id: 1 | 2; label: string; meta: string }[] = [
    { id: 1, label: 'Privacy & terms', meta: 'Local-only notice' },
    { id: 2, label: 'Folder access', meta: 'Optional self-test' },
  ];

  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-[#141415] p-6 text-[#ededed]">
      <div className="grid w-full max-w-3xl grid-cols-1 overflow-hidden rounded-2xl border border-white/[0.08] bg-[#19191b] md:grid-cols-[240px_1fr]">
        {/* Left column: Brand + Steps */}
        <aside className="flex flex-col justify-between border-b border-white/[0.08] bg-[#0f0f10] p-6 md:border-b-0 md:border-r">
          <div>
            <div className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className="flex h-5 w-5 items-center justify-center text-[#ededed]"
              >
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                  <path
                    d="M2 3.5H14M4 8H12M6.5 12.5H9.5"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                  />
                </svg>
              </span>
              <span className="text-[15px] font-medium tracking-[-0.01em] text-[#ededed]">
                Sift
              </span>
            </div>

            <h1 className="mt-8 text-2xl font-medium tracking-[-0.02em] text-[#ededed]">
              Set up Sift
            </h1>
            <p className="mt-2 text-[13px] leading-relaxed text-[#a1a1a6]">
              Local file sorting with live previews and Recycle Bin safety.
            </p>

            <ol className="mt-8 space-y-1.5">
              {steps.map((item) => {
                const active = step === item.id;
                const done = step > item.id;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      disabled={item.id === 2 && !accepted}
                      onClick={() => setStep(item.id)}
                      className={`flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors duration-150 ${
                        active
                          ? 'active-surface text-[#ededed]'
                          : 'text-[#85858b] hover:text-[#a1a1a6] disabled:cursor-not-allowed disabled:opacity-50'
                      }`}
                    >
                      <span
                        className={`font-mono-num flex h-5 w-5 shrink-0 items-center justify-center rounded border text-[11px] ${
                          done
                            ? 'border-[#4cc38a]/40 bg-[#4cc38a]/15 text-[#4cc38a]'
                            : active
                              ? 'border-[#e5a93c]/60 bg-[#e5a93c]/15 text-[#e5a93c]'
                              : 'border-white/[0.10] bg-[#141415] text-[#85858b]'
                        }`}
                      >
                        {done ? <Check className="h-3 w-3" strokeWidth={2.2} /> : item.id}
                      </span>
                      <div className="min-w-0">
                        <div className="text-[13px] font-medium leading-tight">{item.label}</div>
                        <div className="mt-0.5 text-[11px] text-[#85858b]">{item.meta}</div>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>

          <div className="mt-8 hidden border-t border-white/[0.08] pt-4 text-[11px] text-[#85858b] md:block">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-3.5 w-3.5 text-[#85858b]" strokeWidth={1.5} />
              <span>100% offline · zero uploads</span>
            </div>
          </div>
        </aside>

        {/* Right column: Active Step */}
        <section className="flex min-h-[420px] flex-col justify-between p-6 md:p-8">
          {step === 1 ? (
            <div className="space-y-5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-medium text-[#ededed]">Privacy & terms</h2>
                  <p className="mt-1 text-xs text-[#85858b]">
                    How Sift reads your folders and protects your files
                  </p>
                </div>

                <div
                  role="tablist"
                  aria-label="Policy document"
                  className="flex shrink-0 items-center rounded-lg border border-white/[0.08] bg-[#141415] p-0.5"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={docTab === 'privacy'}
                    onClick={() => setDocTab('privacy')}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors duration-150 ${
                      docTab === 'privacy'
                        ? 'active-surface text-[#ededed]'
                        : 'text-[#85858b] hover:text-[#a1a1a6]'
                    }`}
                  >
                    Privacy
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={docTab === 'terms'}
                    onClick={() => setDocTab('terms')}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors duration-150 ${
                      docTab === 'terms'
                        ? 'active-surface text-[#ededed]'
                        : 'text-[#85858b] hover:text-[#a1a1a6]'
                    }`}
                  >
                    Terms
                  </button>
                </div>
              </div>

              {docTab === 'privacy' ? (
                <div className="space-y-3 rounded-xl border border-white/[0.08] bg-[#141415] p-4 text-[13px] leading-relaxed text-[#a1a1a6]">
                  <p>
                    Sift runs strictly on your computer. It has no user accounts, no cloud sync, no
                    analytics, and never uploads file names, contents, or metadata over the
                    network.
                  </p>
                  <ul className="space-y-2 text-xs text-[#a1a1a6]">
                    <li className="flex gap-2.5">
                      <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-[#85858b]" />
                      <span>
                        Reads files only inside folders you explicitly select to scan or preview.
                      </span>
                    </li>
                    <li className="flex gap-2.5">
                      <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-[#85858b]" />
                      <span>
                        Stores preferences, pinned destination paths, recent folder paths, and local
                        rules in a single <span className="font-mono-num text-[#ededed]">config.json</span> file in your app data folder.
                      </span>
                    </li>
                    <li className="flex gap-2.5">
                      <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-[#85858b]" />
                      <span>
                        Text previews read at most the first 64 KB; archive previews inspect the
                        ZIP index without extracting files to disk.
                      </span>
                    </li>
                  </ul>
                </div>
              ) : (
                <div className="space-y-3 rounded-xl border border-white/[0.08] bg-[#141415] p-4 text-[13px] leading-relaxed text-[#a1a1a6]">
                  <p>
                    Sift is provided as-is under open-source terms, without warranty. You stay in
                    control of every change made to your folders.
                  </p>
                  <ul className="space-y-2 text-xs text-[#a1a1a6]">
                    <li className="flex gap-2.5">
                      <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-[#85858b]" />
                      <span>
                        Sift never moves, renames, or deletes files in the background — actions run
                        only when you click or press a shortcut.
                      </span>
                    </li>
                    <li className="flex gap-2.5">
                      <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-[#85858b]" />
                      <span>
                        Deletions go to the Windows Recycle Bin rather than deleting permanently,
                        and moves never overwrite existing files.
                      </span>
                    </li>
                    <li className="flex gap-2.5">
                      <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-[#85858b]" />
                      <span>
                        You remain responsible for reviewing files before applying bulk actions or
                        rules and keeping backups of important data.
                      </span>
                    </li>
                  </ul>
                </div>
              )}

              <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-white/[0.08] bg-[#141415]/60 p-3">
                <span className="relative mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center">
                  <input
                    type="checkbox"
                    checked={accepted}
                    onChange={(e) => setAccepted(e.target.checked)}
                    className="peer h-4 w-4 cursor-pointer appearance-none rounded border border-white/[0.20] bg-[#141415] transition-colors duration-150 checked:border-[#ededed] checked:bg-[#ededed] hover:border-white/[0.35]"
                  />
                  <Check
                    aria-hidden="true"
                    className="pointer-events-none absolute h-3 w-3 text-[#141415] opacity-0 peer-checked:opacity-100"
                    strokeWidth={2.5}
                  />
                </span>
                <span className="text-xs leading-relaxed text-[#ededed]">
                  I understand Sift runs locally and acts on files only when I confirm
                </span>
              </label>
            </div>
          ) : (
            <div className="space-y-5">
              <div>
                <h2 className="text-base font-medium text-[#ededed]">Folder access check</h2>
                <p className="mt-1 text-xs leading-relaxed text-[#85858b]">
                  Windows antivirus Ransomware Shield (such as Avast or Defender) can block new
                  desktop apps from moving or deleting files in protected folders like Downloads.
                  Run a quick test using a tiny temporary file sent to the Recycle Bin.
                </p>
              </div>

              <div className="space-y-2">
                <label className="block text-xs text-[#a1a1a6]">Folder to test</label>
                <div className="flex items-center gap-2">
                  <div className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-lg border border-white/[0.08] bg-[#141415] px-3 text-xs">
                    <FolderOpen className="h-4 w-4 shrink-0 text-[#85858b]" strokeWidth={1.5} />
                    <span className="truncate font-medium text-[#ededed]">
                      {testFolder ? getFolderName(testFolder) : 'No folder selected'}
                    </span>
                    {testFolder && (
                      <span className="font-mono-num hidden truncate text-[11px] text-[#85858b] sm:inline">
                        {testFolder}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleBrowse()}
                    className="h-9 shrink-0 rounded-lg border border-white/[0.08] bg-[#232325] px-3 text-xs font-medium text-[#ededed] transition-colors duration-150 hover:border-white/[0.16]"
                  >
                    Browse
                  </button>
                </div>
              </div>

              <div>
                <button
                  type="button"
                  disabled={!testFolder.trim() || testing}
                  onClick={() => void handleTest()}
                  className="flex h-9 items-center gap-2 rounded-lg border border-white/[0.10] bg-[#232325] px-3.5 text-xs font-medium text-[#ededed] transition-colors duration-150 hover:border-white/[0.18] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {testing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#e5a93c]" />
                  ) : (
                    <ShieldCheck className="h-3.5 w-3.5 text-[#a1a1a6]" strokeWidth={1.5} />
                  )}
                  {testing ? 'Testing access' : checkResult ? 'Test again' : 'Test access'}
                </button>
              </div>

              {checkResult && (
                <div
                  role="status"
                  className={`space-y-3 rounded-xl border p-4 text-xs ${
                    checkResult.ok
                      ? 'border-[#4cc38a]/30 bg-[#4cc38a]/10 text-[#ededed]'
                      : 'border-[#e5a93c]/30 bg-[#e5a93c]/10 text-[#ededed]'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    {checkResult.ok ? (
                      <CheckCircle2
                        className="mt-0.5 h-4 w-4 shrink-0 text-[#4cc38a]"
                        strokeWidth={1.5}
                      />
                    ) : (
                      <AlertTriangle
                        className="mt-0.5 h-4 w-4 shrink-0 text-[#e5a93c]"
                        strokeWidth={1.5}
                      />
                    )}
                    <div className="space-y-1">
                      <div className="font-medium">
                        {checkResult.ok ? 'Access verified' : 'Access blocked'}
                      </div>
                      <p className="text-[#a1a1a6]">{checkResult.message}</p>
                    </div>
                  </div>

                  {!checkResult.ok && checkResult.exePath && (
                    <div className="space-y-3 border-t border-white/[0.08] pt-3">
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-medium text-[#ededed]">
                          1. Copy Sift&apos;s app path
                        </div>
                        <div className="flex items-center gap-2 rounded-lg border border-white/[0.08] bg-[#141415] px-2.5 py-2">
                          <code className="font-mono-num min-w-0 flex-1 truncate text-[11px] text-[#ededed]">
                            {checkResult.exePath}
                          </code>
                          <button
                            type="button"
                            onClick={() => void handleCopyExe()}
                            className="flex shrink-0 items-center gap-1 rounded border border-white/[0.10] bg-[#232325] px-2 py-1 text-[11px] text-[#ededed] hover:border-white/[0.18]"
                          >
                            {copied ? (
                              <>
                                <Check className="h-3 w-3 text-[#4cc38a]" strokeWidth={2} />
                                Copied
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3 text-[#a1a1a6]" strokeWidth={1.5} />
                                Copy path
                              </>
                            )}
                          </button>
                        </div>
                      </div>

                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-medium text-[#ededed]">
                            2. Allow Sift in your security app
                          </span>
                          <div className="flex items-center rounded-md border border-white/[0.08] bg-[#141415] p-0.5 text-[11px]">
                            <button
                              type="button"
                              onClick={() => setAvTab('avast')}
                              className={`rounded px-2 py-0.5 font-medium transition-colors ${
                                avTab === 'avast'
                                  ? 'active-surface text-[#ededed]'
                                  : 'text-[#85858b] hover:text-[#a1a1a6]'
                              }`}
                            >
                              Avast / AVG
                            </button>
                            <button
                              type="button"
                              onClick={() => setAvTab('defender')}
                              className={`rounded px-2 py-0.5 font-medium transition-colors ${
                                avTab === 'defender'
                                  ? 'active-surface text-[#ededed]'
                                  : 'text-[#85858b] hover:text-[#a1a1a6]'
                              }`}
                            >
                              Windows Security
                            </button>
                          </div>
                        </div>

                        {avTab === 'avast' ? (
                          <ol className="list-decimal space-y-1 pl-4 text-[11px] leading-relaxed text-[#a1a1a6]">
                            <li>
                              Open Avast / AVG → <span className="text-[#ededed]">Menu → Settings → General → Blocked &amp; Allowed apps</span>.
                            </li>
                            <li>
                              Click <span className="text-[#ededed]">+ Allow app</span> → <span className="text-[#ededed]">Select app path</span>.
                            </li>
                            <li>
                              Click the <span className="text-[#ededed]">File name</span> box at the bottom, press <span className="text-[#ededed]">Ctrl+V</span> to paste the copied path, and click <span className="text-[#ededed]">Open</span>.
                            </li>
                          </ol>
                        ) : (
                          <ol className="list-decimal space-y-1 pl-4 text-[11px] leading-relaxed text-[#a1a1a6]">
                            <li>
                              Open <span className="text-[#ededed]">Windows Security → Virus &amp; threat protection → Ransomware protection</span>.
                            </li>
                            <li>
                              Click <span className="text-[#ededed]">Allow an app through Controlled folder access → + Add an allowed app → Browse all apps</span>.
                            </li>
                            <li>
                              Click the <span className="text-[#ededed]">File name</span> box at the bottom, press <span className="text-[#ededed]">Ctrl+V</span> to paste the copied path, and click <span className="text-[#ededed]">Open</span>.
                            </li>
                          </ol>
                        )}

                        <p className="text-[11px] text-[#85858b]">
                          Tip: <span className="font-mono-num text-[#a1a1a6]">AppData</span> is hidden in Windows Explorer, so pasting the path into the File name box is the fastest way.
                        </p>
                      </div>

                      <div className="text-[11px] font-medium text-[#ededed]">
                        3. Click <span className="text-[#e5a93c]">Test again</span> above to confirm it works.
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Footer */}
          <div className="mt-8 flex items-center justify-between gap-3 border-t border-white/[0.08] pt-4">
            <div className="flex items-center gap-2">
              {step === 2 ? (
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="flex h-9 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#141415] px-3 text-xs font-medium text-[#a1a1a6] transition-colors duration-150 hover:border-white/[0.14] hover:text-[#ededed]"
                >
                  <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.5} />
                  Back
                </button>
              ) : isRevisit && onClose ? (
                <button
                  type="button"
                  onClick={onClose}
                  className="h-9 rounded-lg border border-white/[0.08] bg-[#141415] px-3 text-xs font-medium text-[#a1a1a6] transition-colors duration-150 hover:border-white/[0.14] hover:text-[#ededed]"
                >
                  Close
                </button>
              ) : (
                <span className="text-[11px] text-[#85858b]">Step 1 of 2</span>
              )}
            </div>

            {step === 1 ? (
              <button
                type="button"
                disabled={!accepted}
                onClick={() => setStep(2)}
                className="btn-primary flex h-9 items-center gap-1.5 rounded-lg px-4 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-35"
              >
                Continue
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void onComplete()}
                className="btn-primary flex h-9 items-center gap-1.5 rounded-lg px-4 text-xs font-medium"
              >
                Continue to Sift
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
              </button>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
