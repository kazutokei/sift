import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ScannedFile, SortRule } from '../../types/sift';
import { SmartRulesPanel } from '../SmartRulesPanel';

const makeFile = (name: string, ext: string, sizeBytes = 1024): ScannedFile => ({
  path: `C:\\Downloads\\${name}`,
  name,
  extension: ext,
  sizeBytes,
  modifiedMs: 1_700_000_000_000,
  createdMs: 1_700_000_000_000,
  category: 'installers',
  isLarge: false,
  isStale: false,
});

const trashRule: SortRule = {
  id: 'rule-1',
  name: 'Half MB installers',
  enabled: true,
  matchExtensions: ['exe'],
  matchNameContains: null,
  matchCategory: null,
  minSizeBytes: 524_288, // 0.5 MB
  minAgeDays: null,
  action: { type: 'trash' },
};

describe('SmartRulesPanel', () => {
  it('preserves fractional MB in editor and closes form if edited rule is deleted', () => {
    const onDelete = vi.fn();
    render(
      <SmartRulesPanel
        files={[makeFile('setup.exe', 'exe', 1_048_576)]}
        rules={[trashRule]}
        onAddRule={vi.fn()}
        onUpdateRule={vi.fn()}
        onDeleteRule={onDelete}
        onPickFolder={vi.fn()}
        onMoveFiles={vi.fn()}
        onTrashFiles={vi.fn()}
        onPreviewFile={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Edit Half MB installers' }));
    expect(screen.getByDisplayValue('0.5')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Delete Half MB installers' }));
    expect(onDelete).toHaveBeenCalledWith('rule-1');
    expect(screen.queryByRole('button', { name: 'Close rule editor' })).not.toBeInTheDocument();
  });

  it('requires two clicks to apply a trash rule and to apply all with trash matches', async () => {
    const onTrash = vi.fn().mockResolvedValue(undefined);
    render(
      <SmartRulesPanel
        files={[makeFile('setup.exe', 'exe', 1_048_576)]}
        rules={[trashRule]}
        onAddRule={vi.fn()}
        onUpdateRule={vi.fn()}
        onDeleteRule={vi.fn()}
        onPickFolder={vi.fn()}
        onMoveFiles={vi.fn()}
        onTrashFiles={onTrash}
        onPreviewFile={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(onTrash).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm trash' }));
    await waitFor(() => {
      expect(onTrash).toHaveBeenCalledWith(['C:\\Downloads\\setup.exe']);
    });

    onTrash.mockClear();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Apply all (1)' })).not.toBeDisabled();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Apply all (1)' }));
    expect(onTrash).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm apply (1)' }));
    await waitFor(() => {
      expect(onTrash).toHaveBeenCalledWith(['C:\\Downloads\\setup.exe']);
    });
  });
});
