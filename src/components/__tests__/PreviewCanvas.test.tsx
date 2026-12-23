import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScannedFile } from '../../types/sift';

const mockGetTextPreview = vi.fn();
const mockGetZipPreview = vi.fn();
const mockGetDocumentPreview = vi.fn();
const mockGetEmbeddedImagePreview = vi.fn();
const mockToAssetUrl = vi.fn((p: string) => `asset://localhost/${encodeURIComponent(p)}`);

vi.mock('../../lib/tauri', () => ({
  getTextPreview: (...args: unknown[]) => mockGetTextPreview(...args),
  getZipPreview: (...args: unknown[]) => mockGetZipPreview(...args),
  getDocumentPreview: (...args: unknown[]) => mockGetDocumentPreview(...args),
  getEmbeddedImagePreview: (...args: unknown[]) => mockGetEmbeddedImagePreview(...args),
  toAssetUrl: (p: string) => mockToAssetUrl(p),
}));

vi.mock('../PdfPreview', () => ({
  PdfPreview: ({ fileName, filePath, onOpenFile }: { fileName: string; filePath: string; onOpenFile: (p: string) => void }) => (
    <div data-testid="pdf-preview">
      <span>PDF · {fileName}</span>
      <button type="button" onClick={() => onOpenFile(filePath)}>
        Open in default app
      </button>
    </div>
  ),
}));

import { PreviewCanvas } from '../PreviewCanvas';

function makeFile(name: string, ext: string, category: ScannedFile['category'] = 'other', sizeBytes = 4096): ScannedFile {
  return {
    path: `C:\\Downloads\\${name}`,
    name,
    extension: ext,
    sizeBytes,
    modifiedMs: 1_700_000_000_000,
    createdMs: 1_700_000_000_000,
    category,
    isLarge: false,
    isStale: false,
  };
}

describe('PreviewCanvas', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders_image_media_pdf_text_zip_and_metadata_variants', async () => {
    const onOpenFile = vi.fn();
    const onRevealFile = vi.fn();
    const onMediaMetadata = vi.fn();

    // 1. Image + zoom toggle
    const { rerender, container } = render(
      <PreviewCanvas
        file={makeFile('photo.png', 'png', 'mediaAssets')}
        onMediaMetadata={onMediaMetadata}
        onOpenFile={onOpenFile}
        onRevealFile={onRevealFile}
      />,
    );

    const img = screen.getByRole('img', { name: 'photo.png' });
    expect(img).toHaveAttribute('src', expect.stringContaining('asset://localhost/'));
    const zoomBtn = screen.getByRole('button', { name: /zoom/i });
    fireEvent.click(zoomBtn);
    expect(zoomBtn).toHaveAttribute('aria-pressed', 'true');

    // 2. Video
    rerender(
      <PreviewCanvas
        file={makeFile('clip.mp4', 'mp4', 'mediaAssets')}
        onMediaMetadata={onMediaMetadata}
        onOpenFile={onOpenFile}
        onRevealFile={onRevealFile}
      />,
    );
    const video = container.querySelector('video');
    expect(video).toBeInTheDocument();
    expect(video).toHaveAttribute('preload', 'metadata');

    // 3. Audio
    rerender(
      <PreviewCanvas
        file={makeFile('track.mp3', 'mp3', 'mediaAssets')}
        onMediaMetadata={onMediaMetadata}
        onOpenFile={onOpenFile}
        onRevealFile={onRevealFile}
      />,
    );
    const audio = container.querySelector('audio');
    expect(audio).toBeInTheDocument();
    expect(audio).toHaveAttribute('preload', 'metadata');

    // 4. PDF
    rerender(
      <PreviewCanvas
        file={makeFile('report.pdf', 'pdf', 'documents')}
        onMediaMetadata={onMediaMetadata}
        onOpenFile={onOpenFile}
        onRevealFile={onRevealFile}
      />,
    );
    await waitFor(() => {
      expect(screen.getByTestId('pdf-preview')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /open in default app/i }));
    expect(onOpenFile).toHaveBeenCalledWith('C:\\Downloads\\report.pdf');

    // 4b. JFIF & WebP images
    rerender(
      <PreviewCanvas
        file={makeFile('meme.jfif', 'jfif', 'mediaAssets')}
        onMediaMetadata={onMediaMetadata}
        onOpenFile={onOpenFile}
        onRevealFile={onRevealFile}
      />,
    );
    expect(screen.getByRole('img', { name: 'meme.jfif' })).toBeInTheDocument();

    // 4c. DOCX document preview
    mockGetDocumentPreview.mockResolvedValueOnce({
      format: 'docx',
      text: 'Quarterly summary paragraph',
      slides: null,
      sheets: null,
      truncated: false,
      note: null,
    });
    rerender(
      <PreviewCanvas
        file={makeFile('report.docx', 'docx', 'documents')}
        onMediaMetadata={onMediaMetadata}
        onOpenFile={onOpenFile}
        onRevealFile={onRevealFile}
      />,
    );
    await waitFor(() => {
      expect(screen.getByText(/Quarterly summary paragraph/)).toBeInTheDocument();
    });

    // 4d. XLSX spreadsheet preview
    mockGetDocumentPreview.mockResolvedValueOnce({
      format: 'xlsx',
      text: null,
      slides: null,
      sheets: [{ name: 'Budget', rows: [['Item', 'Cost'], ['Laptop', '999']], truncated: false }],
      truncated: false,
      note: null,
    });
    rerender(
      <PreviewCanvas
        file={makeFile('budget.xlsx', 'xlsx', 'documents')}
        onMediaMetadata={onMediaMetadata}
        onOpenFile={onOpenFile}
        onRevealFile={onRevealFile}
      />,
    );
    await waitFor(() => {
      expect(screen.getByText('Laptop')).toBeInTheDocument();
    });

    // 4e. PSD embedded preview
    mockGetEmbeddedImagePreview.mockResolvedValueOnce({
      dataUrl: 'data:image/jpeg;base64,/9j/4AAQ',
      width: 1920,
      height: 1080,
      note: 'Photoshop embedded preview · 1920 × 1080',
    });
    rerender(
      <PreviewCanvas
        file={makeFile('poster.psd', 'psd', 'mediaAssets')}
        onMediaMetadata={onMediaMetadata}
        onOpenFile={onOpenFile}
        onRevealFile={onRevealFile}
      />,
    );
    await waitFor(() => {
      expect(screen.getByRole('img', { name: 'poster.psd' })).toBeInTheDocument();
    });

    // 4f. CSV with mid-field quotes & wide body row
    mockGetTextPreview.mockResolvedValueOnce({
      content: 'Item\n12" Monitor,299,In stock\n',
      truncated: false,
      totalBytes: 30,
    });
    rerender(
      <PreviewCanvas
        file={makeFile('items.csv', 'csv', 'documents')}
        onMediaMetadata={onMediaMetadata}
        onOpenFile={onOpenFile}
        onRevealFile={onRevealFile}
      />,
    );
    await waitFor(() => {
      expect(screen.getByText('12" Monitor')).toBeInTheDocument();
    });
    expect(screen.getByText('In stock')).toBeInTheDocument();

    // 5. Text / Code with truncation banner
    mockGetTextPreview.mockResolvedValueOnce({
      content: 'const x = 1;\n',
      truncated: true,
      totalBytes: 120_000,
    });
    rerender(
      <PreviewCanvas
        file={makeFile('notes.ts', 'ts', 'documents')}
        onMediaMetadata={onMediaMetadata}
        onOpenFile={onOpenFile}
        onRevealFile={onRevealFile}
      />,
    );
    await waitFor(() => {
      expect(screen.getByText(/const x = 1;/)).toBeInTheDocument();
    });
    expect(screen.getByText(/truncated/i)).toBeInTheDocument();

    // 6. ZIP archive with entry list + truncation note
    mockGetZipPreview.mockResolvedValueOnce({
      entries: [
        { name: 'src/', uncompressedBytes: 0, isDir: true },
        { name: 'src/index.ts', uncompressedBytes: 2048, isDir: false },
      ],
      totalEntries: 350,
      truncated: true,
    });
    rerender(
      <PreviewCanvas
        file={makeFile('archive.zip', 'zip', 'archives')}
        onMediaMetadata={onMediaMetadata}
        onOpenFile={onOpenFile}
        onRevealFile={onRevealFile}
      />,
    );
    await waitFor(() => {
      expect(screen.getByText('src/index.ts')).toBeInTheDocument();
    });
    expect(screen.getByText(/200 of 350|showing first|truncated/i)).toBeInTheDocument();

    // 7. Fallback metadata card (.exe / .blend)
    rerender(
      <PreviewCanvas
        file={makeFile('setup.exe', 'exe', 'installers')}
        onMediaMetadata={onMediaMetadata}
        onOpenFile={onOpenFile}
        onRevealFile={onRevealFile}
      />,
    );
    expect(screen.getByText('.exe')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /open file/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /show in explorer/i })).toBeInTheDocument();

    rerender(
      <PreviewCanvas
        file={makeFile('scene.blend', 'blend', 'other')}
        onMediaMetadata={onMediaMetadata}
        onOpenFile={onOpenFile}
        onRevealFile={onRevealFile}
      />,
    );
    expect(screen.getByText('.blend')).toBeInTheDocument();
  });
});
