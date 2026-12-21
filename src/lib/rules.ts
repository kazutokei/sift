import type { ScannedFile, SortRule } from '../types/sift';

export const MS_PER_DAY = 86_400_000;

export interface RuleMatchGroup {
  rule: SortRule;
  files: ScannedFile[];
  totalBytes: number;
}

export function ruleHasConditions(rule: SortRule): boolean {
  const hasExt = rule.matchExtensions.some((e) => e.trim().length > 0);
  const hasName = Boolean(rule.matchNameContains && rule.matchNameContains.trim().length > 0);
  const hasCat = rule.matchCategory !== null;
  const hasSize = typeof rule.minSizeBytes === 'number' && rule.minSizeBytes > 0;
  const hasAge = typeof rule.minAgeDays === 'number' && rule.minAgeDays > 0;
  return hasExt || hasName || hasCat || hasSize || hasAge;
}

export function fileMatchesRule(
  file: ScannedFile,
  rule: SortRule,
  nowMs: number = Date.now(),
): boolean {
  if (!ruleHasConditions(rule)) return false;

  const exts = rule.matchExtensions
    .map((e) => e.trim().replace(/^\./, '').toLowerCase())
    .filter(Boolean);
  if (exts.length > 0) {
    const fileExt = file.extension.toLowerCase();
    const fileNameLower = file.name.toLowerCase();
    const extMatch = exts.some((ext) =>
      ext.includes('.') ? fileNameLower.endsWith(`.${ext}`) : fileExt === ext,
    );
    if (!extMatch) return false;
  }

  if (rule.matchNameContains && rule.matchNameContains.trim().length > 0) {
    const needle = rule.matchNameContains.trim().toLowerCase();
    if (!file.name.toLowerCase().includes(needle)) return false;
  }

  if (rule.matchCategory !== null && file.category !== rule.matchCategory) {
    return false;
  }

  if (typeof rule.minSizeBytes === 'number' && rule.minSizeBytes > 0) {
    if (file.sizeBytes < rule.minSizeBytes) return false;
  }

  if (typeof rule.minAgeDays === 'number' && rule.minAgeDays > 0) {
    if (file.modifiedMs <= 0) return false;
    const ageMs = nowMs - file.modifiedMs;
    if (ageMs < rule.minAgeDays * MS_PER_DAY) return false;
  }

  return true;
}

/**
 * Evaluates enabled rules in order using first-match-wins so no file is acted on twice.
 */
export function evaluateRules(
  files: ScannedFile[],
  rules: SortRule[],
  nowMs: number = Date.now(),
): RuleMatchGroup[] {
  const claimed = new Set<string>();
  const groups: RuleMatchGroup[] = [];

  for (const rule of rules) {
    if (!rule.enabled || !ruleHasConditions(rule)) {
      groups.push({ rule, files: [], totalBytes: 0 });
      continue;
    }

    const matched: ScannedFile[] = [];
    let totalBytes = 0;

    for (const file of files) {
      if (claimed.has(file.path)) continue;
      if (fileMatchesRule(file, rule, nowMs)) {
        claimed.add(file.path);
        matched.push(file);
        totalBytes += file.sizeBytes;
      }
    }

    groups.push({ rule, files: matched, totalBytes });
  }

  return groups;
}

export interface StarterRuleTemplate {
  key: string;
  label: string;
  build: () => Omit<SortRule, 'id'>;
}

export const STARTER_RULES: StarterRuleTemplate[] = [
  {
    key: 'old-installers',
    label: 'Old installers (30d+) → Trash',
    build: () => ({
      name: 'Old installers (30d+)',
      enabled: true,
      matchExtensions: ['exe', 'msi', 'msix', 'dmg'],
      matchNameContains: null,
      matchCategory: null,
      minSizeBytes: null,
      minAgeDays: 30,
      action: { type: 'trash' },
    }),
  },
  {
    key: 'screenshots',
    label: 'Screenshots → Move',
    build: () => ({
      name: 'Screenshots',
      enabled: true,
      matchExtensions: ['png', 'jpg', 'jpeg', 'webp'],
      matchNameContains: 'screenshot',
      matchCategory: null,
      minSizeBytes: null,
      minAgeDays: null,
      action: { type: 'moveTo', destDir: '' },
    }),
  },
  {
    key: 'design-assets',
    label: 'Design & 3D files → Move',
    build: () => ({
      name: 'Design & 3D assets',
      enabled: true,
      matchExtensions: ['psd', 'ai', 'fig', 'sketch', 'blend', 'fbx', 'obj', 'glb'],
      matchNameContains: null,
      matchCategory: null,
      minSizeBytes: null,
      minAgeDays: null,
      action: { type: 'moveTo', destDir: '' },
    }),
  },
];
