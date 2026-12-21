import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { PinnedDestination, ScannedFile } from '../../types/sift';

vi.mock('../../lib/tauri', () => ({
  getTextPreview: vi.fn().mockResolvedValue({ content: 'hello', truncated: false, totalBytes: 5 }),
  getZipPreview: vi.fn().mockResolvedValue({ entries: [], totalEntries: 0, truncated: false }),
  toAssetUrl: (p: string) => `asset://localhost/${encodeURIComponent(p)}`,
}));

import { RapidTriage } from '../RapidTriage';

function makeFile(name: string, ext: string, category: ScannedFile['category'] = 'other'): ScannedFile {
  return {
    path: `C:\\Downloads\\${name}`,
    name,
    extension: ext,
    sizeBytes: 1024,
    modifiedMs: 1_700_000_000_000,
    createdMs: 1_700_000_000_000,
    category,
    isLarge: false,
    isStale: false,
  };
}

const PINS: PinnedDestination[] = [
  { id: 'pin-1', label: 'Videos', path: 'D:\\Videos' },
];

describe('RapidTriage', () => {
  it('unmounts_media_element_before_calling_move_or_trash', async () => {
    const videoFile = makeFile('clip.mp4', 'mp4', 'mediaAssets');
    let videoPresentDuringTrash: boolean | null = null;
    let videoPresentDuringMove: boolean | null = null;

    const { container, rerender } = render(
      <RapidTriage
        files={[videoFile]}
        queue={[videoFile.path]}
        currentIndex={0}
        keptPaths={new Set()}
        pinnedDestinations={PINS}
        onKeep={vi.fn()}
        onSkip={vi.fn()}
        onPrev={vi.fn()}
        onNext={vi.fn()}
        onMove={vi.fn(async () => {
          videoPresentDuringMove = container.querySelector('video') !== null;
        })}
        onTrash={vi.fn(async () => {
          videoPresentDuringTrash = container.querySelector('video') !== null;
        })}
        onRename={vi.fn(async () => ({ ok: true }))}
        onAddDestination={vi.fn()}
        onRemoveDestination={vi.fn()}
        onReorderDestinations={vi.fn()}
        onOpenFile={vi.fn()}
        onRevealFile={vi.fn()}
        onBackToSweep={vi.fn()}
      />,
    );

    expect(container.querySelector('video')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /trash/i }));
    await waitFor(() => {
      expect(videoPresentDuringTrash).toBe(false);
    });

    // Re-render audio file and verify move unmounts <audio> before calling onMove
    const audioFile = makeFile('song.mp3', 'mp3', 'mediaAssets');
    let audioPresentDuringMove: boolean | null = null;
    rerender(
      <RapidTriage
        files={[audioFile]}
        queue={[audioFile.path]}
        currentIndex={0}
        keptPaths={new Set()}
        pinnedDestinations={PINS}
        onKeep={vi.fn()}
        onSkip={vi.fn()}
        onPrev={vi.fn()}
        onNext={vi.fn()}
        onMove={vi.fn(async () => {
          audioPresentDuringMove = container.querySelector('audio') !== null;
        })}
        onTrash={vi.fn()}
        onRename={vi.fn(async () => ({ ok: true }))}
        onAddDestination={vi.fn()}
        onRemoveDestination={vi.fn()}
        onReorderDestinations={vi.fn()}
        onOpenFile={vi.fn()}
        onRevealFile={vi.fn()}
        onBackToSweep={vi.fn()}
      />,
    );

    expect(container.querySelector('audio')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^1\s*Videos/i }));
    await waitFor(() => {
      expect(audioPresentDuringMove).toBe(false);
    });
    expect(videoPresentDuringMove).toBeNull();
  });

  it('skip_moves_current_file_to_end_and_advances', () => {
    const f1 = makeFile('first.exe', 'exe', 'installers');
    const f2 = makeFile('second.exe', 'exe', 'installers');
    const f3 = makeFile('third.exe', 'exe', 'installers');

    function Harness() {
      const [queue, setQueue] = useState([f1.path, f2.path, f3.path]);
      const [index, setIndex] = useState(0);

      const handleSkip = (path: string) => {
        setQueue((prev) => {
          const rest = prev.filter((p) => p !== path);
          return [...rest, path];
        });
        setIndex(0);
      };

      return (
        <div>
          <div data-testid="queue-order">{queue.join('|')}</div>
          <RapidTriage
            files={[f1, f2, f3]}
            queue={queue}
            currentIndex={index}
            keptPaths={new Set()}
            pinnedDestinations={PINS}
            onKeep={vi.fn()}
            onSkip={handleSkip}
            onPrev={vi.fn()}
            onNext={vi.fn()}
            onMove={vi.fn()}
            onTrash={vi.fn()}
            onRename={vi.fn(async () => ({ ok: true }))}
            onAddDestination={vi.fn()}
            onRemoveDestination={vi.fn()}
            onReorderDestinations={vi.fn()}
            onOpenFile={vi.fn()}
            onRevealFile={vi.fn()}
            onBackToSweep={vi.fn()}
          />
        </div>
      );
    }

    render(<Harness />);
    expect(screen.getByRole('heading', { level: 2, name: 'first.exe' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /skip/i }));
    expect(screen.getByRole('heading', { level: 2, name: 'second.exe' })).toBeInTheDocument();
    expect(screen.getByTestId('queue-order').textContent).toBe(
      `${f2.path}|${f3.path}|${f1.path}`,
    );
  });

  it('keep_removes_file_from_queue_without_deleting', () => {
    const f1 = makeFile('keep-me.exe', 'exe', 'installers');
    const f2 = makeFile('next-one.exe', 'exe', 'installers');
    const onKeep = vi.fn();
    const onTrash = vi.fn();

    function Harness() {
      const [queue, setQueue] = useState([f1.path, f2.path]);
      return (
        <RapidTriage
          files={[f1, f2]}
          queue={queue}
          currentIndex={0}
          keptPaths={new Set()}
          pinnedDestinations={PINS}
          onKeep={(path) => {
            onKeep(path);
            setQueue((prev) => prev.filter((p) => p !== path));
          }}
          onSkip={vi.fn()}
          onPrev={vi.fn()}
          onNext={vi.fn()}
          onMove={vi.fn()}
          onTrash={onTrash}
          onRename={vi.fn(async () => ({ ok: true }))}
          onAddDestination={vi.fn()}
          onRemoveDestination={vi.fn()}
          onReorderDestinations={vi.fn()}
          onOpenFile={vi.fn()}
          onRevealFile={vi.fn()}
          onBackToSweep={vi.fn()}
        />
      );
    }

    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: /keep/i }));

    expect(onKeep).toHaveBeenCalledWith(f1.path);
    expect(onTrash).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { level: 2, name: 'next-one.exe' })).toBeInTheDocument();
  });

  it('shows_queue_clear_when_queue_is_empty_even_if_unkept_files_exist', () => {
    const unkept = makeFile('remaining.exe', 'exe', 'installers');
    const onBackToSweep = vi.fn();

    render(
      <RapidTriage
        files={[unkept]}
        queue={[]}
        currentIndex={0}
        keptPaths={new Set()}
        pinnedDestinations={PINS}
        onKeep={vi.fn()}
        onSkip={vi.fn()}
        onPrev={vi.fn()}
        onNext={vi.fn()}
        onMove={vi.fn()}
        onTrash={vi.fn()}
        onRename={vi.fn(async () => ({ ok: true }))}
        onAddDestination={vi.fn()}
        onRemoveDestination={vi.fn()}
        onReorderDestinations={vi.fn()}
        onOpenFile={vi.fn()}
        onRevealFile={vi.fn()}
        onBackToSweep={onBackToSweep}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Queue clear' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /back to quick sweep/i }));
    expect(onBackToSweep).toHaveBeenCalledTimes(1);
  });

  it('unmounts_media_element_before_calling_rename', async () => {
    const videoFile = makeFile('clip.mp4', 'mp4', 'mediaAssets');
    let videoPresentDuringRename: boolean | null = null;
    const onRename = vi.fn(async () => {
      videoPresentDuringRename = container.querySelector('video') !== null;
      return { ok: true };
    });

    const { container } = render(
      <RapidTriage
        files={[videoFile]}
        queue={[videoFile.path]}
        currentIndex={0}
        keptPaths={new Set()}
        pinnedDestinations={PINS}
        onKeep={vi.fn()}
        onSkip={vi.fn()}
        onPrev={vi.fn()}
        onNext={vi.fn()}
        onMove={vi.fn()}
        onTrash={vi.fn()}
        onRename={onRename}
        onAddDestination={vi.fn()}
        onRemoveDestination={vi.fn()}
        onReorderDestinations={vi.fn()}
        onOpenFile={vi.fn()}
        onRevealFile={vi.fn()}
        onBackToSweep={vi.fn()}
      />,
    );

    expect(container.querySelector('video')).toBeInTheDocument();

    fireEvent.click(screen.getByTitle('Rename file (R)'));
    const input = screen.getByLabelText('Rename file');
    fireEvent.change(input, { target: { value: 'renamed.mp4' } });
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));

    await waitFor(() => {
      expect(onRename).toHaveBeenCalledWith(videoFile.path, 'renamed.mp4');
    });
    expect(videoPresentDuringRename).toBe(false);
  });
});
