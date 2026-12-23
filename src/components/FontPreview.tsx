import { useEffect, useState } from 'react';
import { Loader2, Type } from 'lucide-react';

interface FontPreviewProps {
  assetUrl: string;
  fileName: string;
  extension: string;
}

let fontCounter = 0;

export function FontPreview({ assetUrl, fileName, extension }: FontPreviewProps) {
  const [family, setFamily] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let loadedFace: FontFace | null = null;
    setLoading(true);
    setError(null);
    setFamily(null);

    if (typeof FontFace === 'undefined' || !document.fonts) {
      setError('Font preview is unavailable in this environment.');
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    const name = `SiftPreviewFont_${++fontCounter}`;

    (async () => {
      try {
        const res = await fetch(assetUrl, { signal: controller.signal });
        if (!res.ok) throw new Error('Could not read font');
        const buffer = await res.arrayBuffer();
        if (cancelled) return;
        const face = new FontFace(name, buffer);
        const loaded = await face.load();
        if (cancelled) return;
        loadedFace = loaded;
        document.fonts.add(loaded);
        setFamily(name);
      } catch {
        if (!cancelled) {
          setError('Could not load font file for preview.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
      if (loadedFace) {
        document.fonts.delete(loadedFace);
      }
    };
  }, [assetUrl]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center justify-between border-b border-white/[0.08] bg-[#141415] px-4 py-2 text-xs">
        <span className="flex items-center gap-2 font-medium text-[#ededed]">
          <Type className="h-3.5 w-3.5 text-[#85858b]" strokeWidth={1.5} />
          Font specimen
        </span>
        <span className="font-mono-num rounded bg-[#232325] px-2 py-0.5 text-[11px] text-[#a1a1a6]">
          .{extension.toLowerCase()}
        </span>
      </div>

      <div className="min-h-0 flex-1 overflow-auto p-6">
        {loading ? (
          <div className="flex h-full items-center justify-center gap-2 text-xs text-[#85858b]">
            <Loader2 className="h-4 w-4 animate-spin text-[#a1a1a6]" />
            <span>Loading font</span>
          </div>
        ) : error ? (
          <div className="flex h-full items-center justify-center text-xs text-[#85858b]">
            {error}
          </div>
        ) : (
          <div className="mx-auto max-w-2xl space-y-6" style={{ fontFamily: `"${family}", sans-serif` }}>
            <div className="border-b border-white/[0.08] pb-4">
              <div className="text-[11px] uppercase tracking-wider text-[#85858b] font-sans">
                {fileName}
              </div>
              <p className="mt-2 text-3xl leading-snug text-[#ededed]">
                The quick brown fox jumps over the lazy dog.
              </p>
            </div>

            <div className="space-y-2 text-lg leading-relaxed text-[#ededed]/90">
              <div>ABCDEFGHIJKLMNOPQRSTUVWXYZ</div>
              <div>abcdefghijklmnopqrstuvwxyz</div>
              <div>0123456789 !@#$%&amp;*()—+=[]{}</div>
            </div>

            <div className="space-y-3 border-t border-white/[0.08] pt-4 text-[#a1a1a6]">
              <div>
                <span className="font-mono-num mr-3 text-[10px] text-[#85858b] font-sans">14px</span>
                <span className="text-[14px] text-[#ededed]">
                  Pack my box with five dozen liquor jugs.
                </span>
              </div>
              <div>
                <span className="font-mono-num mr-3 text-[10px] text-[#85858b] font-sans">22px</span>
                <span className="text-[22px] text-[#ededed]">
                  Sphinx of black quartz, judge my vow.
                </span>
              </div>
              <div>
                <span className="font-mono-num mr-3 text-[10px] text-[#85858b] font-sans">34px</span>
                <span className="text-[34px] text-[#ededed]">
                  Aa Bb Cc 123
                </span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
