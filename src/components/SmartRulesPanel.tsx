import { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  FolderInput,
  Pencil,
  Play,
  Plus,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { CATEGORY_LABELS, formatBytes, getFolderName } from '../lib/format';
import { evaluateRules, STARTER_RULES } from '../lib/rules';
import type { FileCategory, RuleAction, ScannedFile, SortRule } from '../types/sift';

interface SmartRulesPanelProps {
  files: ScannedFile[];
  rules: SortRule[];
  onAddRule: (rule: Omit<SortRule, 'id'>) => Promise<void> | void;
  onUpdateRule: (rule: SortRule) => Promise<void> | void;
  onDeleteRule: (id: string) => Promise<void> | void;
  onPickFolder: () => Promise<string | null> | string | null | void;
  onMoveFiles: (paths: string[], destDir: string) => Promise<unknown> | void;
  onTrashFiles: (paths: string[]) => Promise<unknown> | void;
  onPreviewFile: (path: string) => void;
}

const BYTES_PER_MB = 1_048_576;

interface DraftState {
  id: string | null;
  name: string;
  extensions: string;
  nameContains: string;
  category: FileCategory | '';
  minSizeMb: string;
  minAgeDays: string;
  actionType: 'moveTo' | 'trash';
  destDir: string;
}

function emptyDraft(): DraftState {
  return {
    id: null,
    name: '',
    extensions: '',
    nameContains: '',
    category: '',
    minSizeMb: '',
    minAgeDays: '',
    actionType: 'moveTo',
    destDir: '',
  };
}

function ruleToDraft(rule: SortRule): DraftState {
  return {
    id: rule.id,
    name: rule.name,
    extensions: rule.matchExtensions.join(', '),
    nameContains: rule.matchNameContains ?? '',
    category: rule.matchCategory ?? '',
    minSizeMb: rule.minSizeBytes
      ? String(Number((rule.minSizeBytes / BYTES_PER_MB).toFixed(2)))
      : '',
    minAgeDays: rule.minAgeDays ? String(rule.minAgeDays) : '',
    actionType: rule.action.type,
    destDir: rule.action.type === 'moveTo' ? rule.action.destDir : '',
  };
}

function summarizeConditions(rule: SortRule): string {
  const parts: string[] = [];
  if (rule.matchExtensions.length > 0) {
    parts.push(rule.matchExtensions.map((e) => `.${e.replace(/^\./, '')}`).join(', '));
  }
  if (rule.matchNameContains?.trim()) {
    parts.push(`name contains "${rule.matchNameContains.trim()}"`);
  }
  if (rule.matchCategory) {
    parts.push(CATEGORY_LABELS[rule.matchCategory]);
  }
  if (rule.minSizeBytes && rule.minSizeBytes > 0) {
    parts.push(`≥ ${formatBytes(rule.minSizeBytes)}`);
  }
  if (rule.minAgeDays && rule.minAgeDays > 0) {
    parts.push(`older than ${rule.minAgeDays}d`);
  }
  return parts.length > 0 ? parts.join(' · ') : 'No conditions set';
}

export function SmartRulesPanel({
  files,
  rules,
  onAddRule,
  onUpdateRule,
  onDeleteRule,
  onPickFolder,
  onMoveFiles,
  onTrashFiles,
  onPreviewFile,
}: SmartRulesPanelProps) {
  const [draft, setDraft] = useState<DraftState | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [expandedRuleId, setExpandedRuleId] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  const [confirmRuleId, setConfirmRuleId] = useState<string | null>(null);
  const [confirmApplyAll, setConfirmApplyAll] = useState(false);

  useEffect(() => {
    setConfirmRuleId(null);
    setConfirmApplyAll(false);
  }, [files, rules]);

  useEffect(() => {
    if (!confirmRuleId) return;
    const t = setTimeout(() => setConfirmRuleId(null), 4000);
    return () => clearTimeout(t);
  }, [confirmRuleId]);

  useEffect(() => {
    if (!confirmApplyAll) return;
    const t = setTimeout(() => setConfirmApplyAll(false), 4000);
    return () => clearTimeout(t);
  }, [confirmApplyAll]);

  const matchGroups = useMemo(() => evaluateRules(files, rules), [files, rules]);
  const totalMatchedCount = matchGroups.reduce((sum, g) => sum + g.files.length, 0);

  const handleSaveDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    setFormError(null);

    const name = draft.name.trim();
    if (!name) {
      setFormError('Give this rule a short name.');
      return;
    }

    const matchExtensions = draft.extensions
      .split(',')
      .map((s) => s.trim().replace(/^\./, '').toLowerCase())
      .filter(Boolean);
    const matchNameContains = draft.nameContains.trim() || null;
    const matchCategory = draft.category ? draft.category : null;
    const parsedMb = draft.minSizeMb.trim() ? Number.parseFloat(draft.minSizeMb) : NaN;
    const minSizeBytes =
      Number.isFinite(parsedMb) && parsedMb > 0 ? Math.round(parsedMb * BYTES_PER_MB) : null;
    const parsedDays = draft.minAgeDays.trim() ? Number.parseInt(draft.minAgeDays, 10) : NaN;
    const minAgeDays = Number.isFinite(parsedDays) && parsedDays > 0 ? parsedDays : null;

    if (
      matchExtensions.length === 0 &&
      !matchNameContains &&
      !matchCategory &&
      !minSizeBytes &&
      !minAgeDays
    ) {
      setFormError('Add at least one condition (extension, name, category, size, or age).');
      return;
    }

    if (draft.actionType === 'moveTo' && !draft.destDir.trim()) {
      setFormError('Choose a destination folder for Move rules.');
      return;
    }

    const action: RuleAction =
      draft.actionType === 'trash'
        ? { type: 'trash' }
        : { type: 'moveTo', destDir: draft.destDir.trim() };

    if (draft.id) {
      const existing = rules.find((r) => r.id === draft.id);
      await onUpdateRule({
        id: draft.id,
        name,
        enabled: existing?.enabled ?? true,
        matchExtensions,
        matchNameContains,
        matchCategory,
        minSizeBytes,
        minAgeDays,
        action,
      });
    } else {
      await onAddRule({
        name,
        enabled: true,
        matchExtensions,
        matchNameContains,
        matchCategory,
        minSizeBytes,
        minAgeDays,
        action,
      });
    }

    setDraft(null);
  };

  const applyRuleGroup = async (rule: SortRule, matched: ScannedFile[]) => {
    if (matched.length === 0 || applying) return;
    if (rule.action.type === 'trash' && confirmRuleId !== rule.id) {
      setConfirmRuleId(rule.id);
      return;
    }
    setConfirmRuleId(null);
    setApplying(true);
    try {
      const paths = matched.map((f) => f.path);
      if (rule.action.type === 'trash') {
        await onTrashFiles(paths);
      } else {
        await onMoveFiles(paths, rule.action.destDir);
      }
    } finally {
      setApplying(false);
    }
  };

  const applyAllRules = async () => {
    if (totalMatchedCount === 0 || applying) return;
    const hasTrashMatches = matchGroups.some(
      (g) => g.files.length > 0 && g.rule.action.type === 'trash',
    );
    if (hasTrashMatches && !confirmApplyAll) {
      setConfirmApplyAll(true);
      return;
    }
    setConfirmApplyAll(false);
    setApplying(true);
    try {
      for (const group of matchGroups) {
        if (group.files.length === 0) continue;
        const paths = group.files.map((f) => f.path);
        if (group.rule.action.type === 'trash') {
          await onTrashFiles(paths);
        } else {
          await onMoveFiles(paths, group.rule.action.destDir);
        }
      }
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-[#19191b] px-4 py-3">
        <div>
          <h3 className="text-sm font-medium text-[#ededed]">Smart rules</h3>
          <p className="text-xs text-[#94949b]">
            Deterministic local rules: moves support Undo; trash goes to the Recycle Bin
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setFormError(null);
              setDraft(emptyDraft());
            }}
            className="flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#232325] px-3 text-xs font-medium text-[#ededed] transition-colors duration-150 hover:border-white/[0.16]"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={1.5} />
            New rule
          </button>
          <button
            type="button"
            disabled={totalMatchedCount === 0 || applying}
            onClick={() => void applyAllRules()}
            className="btn-primary flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-35"
          >
            <Play className="h-3.5 w-3.5" strokeWidth={1.5} />
            {confirmApplyAll
              ? `Confirm apply (${totalMatchedCount})`
              : `Apply all (${totalMatchedCount})`}
          </button>
        </div>
      </div>

      {/* Inline Editor Form */}
      {draft && (
        <form
          onSubmit={(e) => void handleSaveDraft(e)}
          className="space-y-3 rounded-xl border border-white/[0.12] bg-[#19191b] p-4"
        >
          <div className="flex items-center justify-between">
            <div className="text-xs font-medium text-[#ededed]">
              {draft.id ? 'Edit rule' : 'Create rule'}
            </div>
            <button
              type="button"
              aria-label="Close rule editor"
              onClick={() => setDraft(null)}
              className="rounded p-1 text-[#85858b] hover:bg-[#232325] hover:text-[#ededed]"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.5} />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs text-[#a1a1a6]">Rule name</label>
              <input
                type="text"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                placeholder="Old installers"
                className="w-full rounded-lg border border-white/[0.10] bg-[#141415] px-2.5 py-1.5 text-xs text-[#ededed] outline-none focus:border-[#e5a93c]/70"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs text-[#a1a1a6]">
                Extensions (comma-separated)
              </label>
              <input
                type="text"
                value={draft.extensions}
                onChange={(e) => setDraft({ ...draft, extensions: e.target.value })}
                placeholder="exe, msi, dmg"
                className="font-mono-num w-full rounded-lg border border-white/[0.10] bg-[#141415] px-2.5 py-1.5 text-xs text-[#ededed] outline-none focus:border-[#e5a93c]/70"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs text-[#a1a1a6]">Filename contains</label>
              <input
                type="text"
                value={draft.nameContains}
                onChange={(e) => setDraft({ ...draft, nameContains: e.target.value })}
                placeholder="screenshot"
                className="w-full rounded-lg border border-white/[0.10] bg-[#141415] px-2.5 py-1.5 text-xs text-[#ededed] outline-none focus:border-[#e5a93c]/70"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs text-[#a1a1a6]">Category</label>
              <select
                value={draft.category}
                onChange={(e) =>
                  setDraft({ ...draft, category: e.target.value as FileCategory | '' })
                }
                className="w-full rounded-lg border border-white/[0.10] bg-[#141415] px-2.5 py-1.5 text-xs text-[#ededed] outline-none focus:border-[#e5a93c]/70"
              >
                <option value="">Any category</option>
                <option value="installers">Installers</option>
                <option value="archives">Archives</option>
                <option value="mediaAssets">Media & assets</option>
                <option value="documents">Documents</option>
                <option value="other">Other</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs text-[#a1a1a6]">Min size (MB)</label>
              <input
                type="number"
                min={0}
                step="any"
                value={draft.minSizeMb}
                onChange={(e) => setDraft({ ...draft, minSizeMb: e.target.value })}
                placeholder="Any"
                className="font-mono-num w-full rounded-lg border border-white/[0.10] bg-[#141415] px-2.5 py-1.5 text-xs text-[#ededed] outline-none focus:border-[#e5a93c]/70"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs text-[#a1a1a6]">Min age (days)</label>
              <input
                type="number"
                min={0}
                value={draft.minAgeDays}
                onChange={(e) => setDraft({ ...draft, minAgeDays: e.target.value })}
                placeholder="Any"
                className="font-mono-num w-full rounded-lg border border-white/[0.10] bg-[#141415] px-2.5 py-1.5 text-xs text-[#ededed] outline-none focus:border-[#e5a93c]/70"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-white/[0.08] pt-3">
            <select
              aria-label="Rule action"
              value={draft.actionType}
              onChange={(e) =>
                setDraft({ ...draft, actionType: e.target.value as 'moveTo' | 'trash' })
              }
              className="rounded-lg border border-white/[0.10] bg-[#141415] px-2.5 py-1.5 text-xs text-[#ededed] outline-none focus:border-[#e5a93c]/70"
            >
              <option value="moveTo">Move to folder</option>
              <option value="trash">Send to Recycle Bin</option>
            </select>

            {draft.actionType === 'moveTo' && (
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <input
                  type="text"
                  value={draft.destDir}
                  onChange={(e) => setDraft({ ...draft, destDir: e.target.value })}
                  placeholder="Destination folder path"
                  className="font-mono-num min-w-0 flex-1 rounded-lg border border-white/[0.10] bg-[#141415] px-2.5 py-1.5 text-xs text-[#ededed] outline-none focus:border-[#e5a93c]/70"
                />
                <button
                  type="button"
                  onClick={async () => {
                    const picked = await onPickFolder();
                    if (typeof picked === 'string' && picked.trim()) {
                      setDraft((prev) => (prev ? { ...prev, destDir: picked } : prev));
                    }
                  }}
                  className="flex shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#232325] px-2.5 py-1.5 text-xs text-[#ededed] hover:border-white/[0.16]"
                >
                  <FolderInput className="h-3.5 w-3.5 text-[#a1a1a6]" strokeWidth={1.5} />
                  Browse
                </button>
              </div>
            )}
          </div>

          {formError && (
            <p role="alert" className="text-xs text-[#e5484d]">
              {formError}
            </p>
          )}

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setDraft(null)}
              className="rounded-lg border border-white/[0.08] bg-[#141415] px-3 py-1.5 text-xs text-[#a1a1a6] hover:text-[#ededed]"
            >
              Cancel
            </button>
            <button type="submit" className="btn-primary rounded-lg px-3 py-1.5 text-xs font-medium">
              Save rule
            </button>
          </div>
        </form>
      )}

      {/* Starter Templates when empty */}
      {rules.length === 0 && !draft && (
        <div className="flex flex-col items-center justify-center rounded-xl border border-white/[0.08] bg-[#19191b]/60 px-6 py-12 text-center">
          <SlidersHorizontal className="mb-3 h-7 w-7 text-[#85858b]" strokeWidth={1.5} />
          <h4 className="text-sm font-medium text-[#ededed]">No rules yet</h4>
          <p className="mt-1 max-w-sm text-xs text-[#85858b]">
            Start from a template or create your own rule. Nothing runs automatically until you click
            Apply.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            {STARTER_RULES.map((tpl) => (
              <button
                key={tpl.key}
                type="button"
                onClick={async () => {
                  const built = tpl.build();
                  if (built.action.type === 'moveTo' && !built.action.destDir) {
                    setFormError(null);
                    setDraft({
                      id: null,
                      name: built.name,
                      extensions: built.matchExtensions.join(', '),
                      nameContains: built.matchNameContains ?? '',
                      category: built.matchCategory ?? '',
                      minSizeMb: '',
                      minAgeDays: built.minAgeDays ? String(built.minAgeDays) : '',
                      actionType: 'moveTo',
                      destDir: '',
                    });
                  } else {
                    await onAddRule(built);
                  }
                }}
                className="rounded-lg border border-white/[0.08] bg-[#232325] px-3 py-1.5 text-xs text-[#ededed] transition-colors duration-150 hover:border-white/[0.16]"
              >
                {tpl.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Rule Cards */}
      {matchGroups.length > 0 && (
        <div className="space-y-2.5">
          {matchGroups.map(({ rule, files: matched, totalBytes }) => {
            const expanded = expandedRuleId === rule.id;
            const actionLabel =
              rule.action.type === 'trash'
                ? 'Recycle Bin'
                : `Move → ${getFolderName(rule.action.destDir)}`;

            return (
              <section
                key={rule.id}
                className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#19191b]/70"
              >
                <div className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={rule.enabled}
                    aria-label={`Toggle ${rule.name}`}
                    onClick={() => void onUpdateRule({ ...rule, enabled: !rule.enabled })}
                    className={`relative flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-150 ${
                      rule.enabled
                        ? 'border-[#ededed] bg-[#ededed]'
                        : 'border-white/[0.12] bg-[#141415]'
                    }`}
                  >
                    <span
                      className={`h-3.5 w-3.5 rounded-full transition-transform duration-150 ${
                        rule.enabled
                          ? 'translate-x-[18px] bg-[#141415]'
                          : 'translate-x-[2px] bg-[#85858b]'
                      }`}
                    />
                  </button>

                  <button
                    type="button"
                    onClick={() => setExpandedRuleId(expanded ? null : rule.id)}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                  >
                    {expanded ? (
                      <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#85858b]" strokeWidth={1.5} />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#85858b]" strokeWidth={1.5} />
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium text-[#ededed]">
                          {rule.name}
                        </span>
                        <span
                          className={`text-[11px] ${
                            rule.action.type === 'trash' ? 'text-[#e5484d]' : 'text-[#a1a1a6]'
                          }`}
                        >
                          {actionLabel}
                        </span>
                      </div>
                      <div className="truncate text-xs text-[#85858b]">
                        {summarizeConditions(rule)}
                      </div>
                    </div>
                  </button>

                  <div className="font-mono-num shrink-0 text-right text-xs text-[#a1a1a6]">
                    {matched.length} {matched.length === 1 ? 'file' : 'files'}
                    {matched.length > 0 ? ` · ${formatBytes(totalBytes)}` : ''}
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      disabled={matched.length === 0 || !rule.enabled || applying}
                      onClick={() => void applyRuleGroup(rule, matched)}
                      className="rounded-md border border-white/[0.08] bg-[#232325] px-2.5 py-1 text-xs font-medium text-[#ededed] transition-colors duration-150 hover:border-white/[0.16] disabled:cursor-not-allowed disabled:opacity-35"
                    >
                      {confirmRuleId === rule.id ? 'Confirm trash' : 'Apply'}
                    </button>
                    <button
                      type="button"
                      aria-label={`Edit ${rule.name}`}
                      onClick={() => {
                        setFormError(null);
                        setDraft(ruleToDraft(rule));
                      }}
                      className="rounded-md p-1.5 text-[#85858b] hover:bg-[#232325] hover:text-[#ededed]"
                    >
                      <Pencil className="h-3.5 w-3.5" strokeWidth={1.5} />
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${rule.name}`}
                      onClick={() => {
                        if (draft?.id === rule.id) setDraft(null);
                        void onDeleteRule(rule.id);
                      }}
                      className="rounded-md p-1.5 text-[#85858b] hover:bg-[#e5484d]/15 hover:text-[#e5484d]"
                    >
                      <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                    </button>
                  </div>
                </div>

                {expanded && (
                  <div className="border-t border-white/[0.06] bg-[#141415]/60">
                    {matched.length === 0 ? (
                      <div className="px-4 py-3 text-xs text-[#85858b]">
                        No files currently match this rule
                      </div>
                    ) : (
                      <div className="max-h-60 divide-y divide-white/[0.05] overflow-y-auto">
                        {matched.map((file) => (
                          <button
                            key={file.path}
                            type="button"
                            onClick={() => onPreviewFile(file.path)}
                            className="flex w-full items-center justify-between gap-3 px-4 py-2 text-left text-xs hover:bg-[#232325]/60"
                          >
                            <span className="truncate text-[#ededed]">{file.name}</span>
                            <span className="font-mono-num shrink-0 text-[#85858b]">
                              {formatBytes(file.sizeBytes)}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
