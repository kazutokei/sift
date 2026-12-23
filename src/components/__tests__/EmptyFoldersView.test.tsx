import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { EmptyFolder } from '../../types/sift';
import { EmptyFoldersView } from '../EmptyFoldersView';

const makeFolder = (name: string): EmptyFolder => ({
  path: `C:\\Downloads\\${name}`,
  name,
  modifiedMs: 1_700_000_000_000,
});

describe('EmptyFoldersView', () => {
  it('renders empty state when no empty folders exist', () => {
    render(
      <EmptyFoldersView folders={[]} onTrashFolders={vi.fn()} onRevealFolder={vi.fn()} />,
    );
    expect(screen.getByText('No empty folders found')).toBeInTheDocument();
  });

  it('trashes a single folder on first click', () => {
    const onTrash = vi.fn();
    render(
      <EmptyFoldersView
        folders={[makeFolder('empty-a')]}
        onTrashFolders={onTrash}
        onRevealFolder={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select empty-a' }));
    fireEvent.click(screen.getByRole('button', { name: 'Trash selected (1)' }));
    expect(onTrash).toHaveBeenCalledWith(['C:\\Downloads\\empty-a']);
  });

  it('requires two clicks to trash multiple empty folders', () => {
    const onTrash = vi.fn();
    render(
      <EmptyFoldersView
        folders={[makeFolder('empty-a'), makeFolder('empty-b')]}
        onTrashFolders={onTrash}
        onRevealFolder={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Select all (2)' }));
    const trashBtn = screen.getByRole('button', { name: 'Trash selected (2)' });
    fireEvent.click(trashBtn);
    expect(onTrash).not.toHaveBeenCalled();

    const confirmBtn = screen.getByRole('button', { name: 'Confirm trash (2)' });
    fireEvent.click(confirmBtn);
    expect(onTrash).toHaveBeenCalledWith(['C:\\Downloads\\empty-a', 'C:\\Downloads\\empty-b']);
  });
});
