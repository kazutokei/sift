import { describe, expect, it } from 'vitest';
import type { ScannedFile, SortRule } from '../../types/sift';
import { evaluateRules, fileMatchesRule, MS_PER_DAY, ruleHasConditions } from '../rules';

const NOW = 1_700_000_000_000;

function makeFile(overrides: Partial<ScannedFile> & { path: string; name: string }): ScannedFile {
  return {
    extension: 'txt',
    sizeBytes: 1000,
    modifiedMs: NOW,
    createdMs: NOW,
    category: 'documents',
    isLarge: false,
    isStale: false,
    ...overrides,
  };
}

function makeRule(overrides: Partial<SortRule> & { id: string; name: string }): SortRule {
  return {
    enabled: true,
    matchExtensions: [],
    matchNameContains: null,
    matchCategory: null,
    minSizeBytes: null,
    minAgeDays: null,
    action: { type: 'trash' },
    ...overrides,
  };
}

describe('rules engine', () => {
  it('matches_extension_name_category_size_and_age_conditions', () => {
    const rule = makeRule({
      id: 'r1',
      name: 'Old large installer',
      matchExtensions: ['.exe', 'msi'],
      matchNameContains: 'setup',
      matchCategory: 'installers',
      minSizeBytes: 5000,
      minAgeDays: 30,
    });

    const match = makeFile({
      path: 'D:\\Downloads\\app_setup.exe',
      name: 'app_setup.exe',
      extension: 'exe',
      category: 'installers',
      sizeBytes: 8000,
      modifiedMs: NOW - 45 * MS_PER_DAY,
    });

    const tooNew = { ...match, modifiedMs: NOW - 5 * MS_PER_DAY };
    const tooSmall = { ...match, sizeBytes: 1000 };
    const wrongName = { ...match, name: 'other.exe' };
    const wrongExt = { ...match, extension: 'zip', name: 'app_setup.zip' };

    expect(fileMatchesRule(match, rule, NOW)).toBe(true);
    expect(fileMatchesRule(tooNew, rule, NOW)).toBe(false);
    expect(fileMatchesRule(tooSmall, rule, NOW)).toBe(false);
    expect(fileMatchesRule(wrongName, rule, NOW)).toBe(false);
    expect(fileMatchesRule(wrongExt, rule, NOW)).toBe(false);
  });

  it('blank_rule_matches_nothing', () => {
    const emptyRule = makeRule({ id: 'empty', name: 'Empty' });
    const file = makeFile({ path: 'D:\\Downloads\\a.txt', name: 'a.txt' });

    expect(ruleHasConditions(emptyRule)).toBe(false);
    expect(fileMatchesRule(file, emptyRule, NOW)).toBe(false);
  });

  it('first_matching_rule_wins_per_file', () => {
    const file = makeFile({
      path: 'D:\\Downloads\\setup.exe',
      name: 'setup.exe',
      extension: 'exe',
      category: 'installers',
      sizeBytes: 2048,
    });

    const r1 = makeRule({ id: 'r1', name: 'First', matchExtensions: ['exe'] });
    const r2 = makeRule({ id: 'r2', name: 'Second', matchCategory: 'installers' });

    const groups = evaluateRules([file], [r1, r2], NOW);
    expect(groups[0].files).toHaveLength(1);
    expect(groups[0].totalBytes).toBe(2048);
    expect(groups[1].files).toHaveLength(0);
    expect(groups[1].totalBytes).toBe(0);
  });
});
