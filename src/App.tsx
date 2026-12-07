import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Image as ImageIcon, Loader2, X } from 'lucide-react';
import {
  createDefaultReliefParams,
  type ExportBitDepth,
  type ExportResolution,
  type PaletteMode,
  type ReliefParams,
  type SourceImageData,
  type ViewMode,
} from './types/relief';
import { useReliefProcessor } from './hooks/useReliefProcessor';
import { TopBar } from './components/TopBar';
import { ControlSidebar } from './components/ControlSidebar';
import { DropZoneOverlay } from './components/DropZoneOverlay';
import { ReliefViewer3D } from './components/ReliefViewer3D';
import { HeightMapViewport } from './components/HeightMapViewport';
import { SplitCompareViewport } from './components/SplitCompareViewport';

interface ExportToast {
  filename: string;
  width: number;
  height: number;
  maxHeightMm: number;
  bitDepth: ExportBitDepth;
}

function OriginalImageViewport({
  source,
}: {
  source: SourceImageData | null;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !source) return;

    canvas.width = source.previewWidth;
    canvas.height = source.previewHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const imgData = new ImageData(
      new Uint8ClampedArray(source.previewRgba),
      source.previewWidth,
      source.previewHeight
    );
    ctx.putImageData(imgData, 0, 0);
  }, [source]);

  if (!source) {
    return (
      <div className="h-full w-full flex flex-col items-center justify-center text-slate-500 gap-2">
        <ImageIcon className="w-8 h-8" />
        <p className="text-xs">Upload or select a sample photo to preview</p>
      </div>
    );
  }

  return (
    <div className="relative h-full w-full flex items-center justify-center p-3 sm:p-6 bg-[#0d1117]">
      <div className="relative max-w-full max-h-full flex items-center justify-center rounded-lg overflow-hidden border border-slate-700/80 bg-[#161b22] shadow-2xl">
        <canvas
          ref={canvasRef}
          className="max-w-full max-h-full w-auto h-auto block object-contain"
        />
      </div>
      <div className="absolute top-3 left-3 px-2.5 py-1 rounded-md bg-[#161b22]/90 border border-slate-800 text-[11px] text-slate-300 font-mono-num backdrop-blur-sm">
        Original · {source.width} × {source.height} px
      </div>
    </div>
  );
}

export default function App() {
  const [params, setParams] = useState<ReliefParams>(() =>
    createDefaultReliefParams()
  );
  const [viewMode, setViewMode] = useState<ViewMode>('3d');
  const [palette, setPalette] = useState<PaletteMode>('grayscale');
  const [bitDepth, setBitDepth] = useState<ExportBitDepth>(16);
  const [exportResolution, setExportResolution] =
    useState<ExportResolution>('source');
  const [isDragging, setIsDragging] = useState(false);
  const [exportToast, setExportToast] = useState<ExportToast | null>(null);
  const dragCounterRef = useRef(0);

  const {
    source,
    activeSampleId,
    result,
    isProcessing,
    isExporting,
    neuralStatus,
    neuralProgress,
    neuralMessage,
    error,
    loadImageFile,
    loadSample,
    exportHeightmapPng,
  } = useReliefProcessor(params);

  const handleDownloadPng = useCallback(async () => {
    const exported = await exportHeightmapPng(bitDepth, exportResolution);
    if (exported) {
      setExportToast(exported);
    }
  }, [bitDepth, exportHeightmapPng, exportResolution]);

  // Auto-dismiss export confirmation toast
  useEffect(() => {
    if (!exportToast) return;
    const timer = window.setTimeout(() => {
      setExportToast(null);
    }, 5500);
    return () => window.clearTimeout(timer);
  }, [exportToast]);

  // Global clipboard paste support for images
  useEffect(() => {
    const handlePaste = (event: ClipboardEvent) => {
      const items = event.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i += 1) {
        const item = items[i];
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            event.preventDefault();
            loadImageFile(file);
            return;
          }
        }
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [loadImageFile]);

  // Full-window drag-and-drop image upload
  useEffect(() => {
    const hasFiles = (event: DragEvent) =>
      Array.from(event.dataTransfer?.types ?? []).includes('Files');

    const handleDragEnter = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      dragCounterRef.current += 1;
      setIsDragging(true);
    };

    const handleDragOver = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
    };

    const handleDragLeave = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
      if (dragCounterRef.current === 0) {
        setIsDragging(false);
      }
    };

    const handleDrop = (event: DragEvent) => {
      event.preventDefault();
      dragCounterRef.current = 0;
      setIsDragging(false);

      const file = event.dataTransfer?.files?.[0];
      if (file && file.type.startsWith('image/')) {
        loadImageFile(file);
      }
    };

    window.addEventListener('dragenter', handleDragEnter);
    window.addEventListener('dragover', handleDragOver);
    window.addEventListener('dragleave', handleDragLeave);
    window.addEventListener('drop', handleDrop);

    return () => {
      window.removeEventListener('dragenter', handleDragEnter);
      window.removeEventListener('dragover', handleDragOver);
      window.removeEventListener('dragleave', handleDragLeave);
      window.removeEventListener('drop', handleDrop);
    };
  }, [loadImageFile]);

  return (
    <div className="min-h-dvh lg:h-screen flex flex-col bg-[#0d1117] text-slate-100 lg:overflow-hidden">
      <TopBar
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        activeSampleId={activeSampleId}
        sourceName={source?.name ?? null}
        onUploadFile={loadImageFile}
        onSelectSample={loadSample}
        onDownloadPng={handleDownloadPng}
        isExporting={isExporting}
        canExport={Boolean(source)}
      />

      <div className="flex-1 min-h-0 flex flex-col lg:flex-row lg:overflow-hidden">
        {/* Main Viewport */}
        <main className="relative w-full h-[52vh] min-h-[340px] max-h-[520px] shrink-0 lg:h-auto lg:max-h-none lg:flex-1 lg:min-w-0 lg:min-h-0 bg-[#0d1117] overflow-hidden">
          {error && (
            <div
              role="alert"
              className="absolute top-3 left-1/2 -translate-x-1/2 z-30 max-w-lg w-[calc(100%-2rem)] flex items-center gap-2 px-3 py-2 rounded-lg bg-rose-950/95 border border-rose-500/50 text-rose-200 text-xs shadow-xl backdrop-blur-sm"
            >
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
              <span className="truncate">{error}</span>
            </div>
          )}

          {params.depthMode === 'ai-depth' &&
            (neuralStatus === 'downloading' || neuralStatus === 'inferring') && (
              <div
                role="status"
                aria-live="polite"
                className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 z-20 max-w-xs sm:max-w-sm w-[calc(100%-2rem)] rounded-lg bg-[#161b22]/95 border border-cyan-500/40 px-3 py-2 text-xs shadow-xl backdrop-blur-md space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2 text-cyan-300">
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    <span className="truncate">
                      Estimating 3D depth (closest = highest)…
                    </span>
                  </span>
                  <span className="font-mono-num shrink-0">
                    {Math.round(neuralProgress)}%
                  </span>
                </div>
                <div className="h-1 w-full rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-cyan-400 transition-all duration-200"
                    style={{
                      width: `${Math.max(4, Math.min(100, neuralProgress))}%`,
                    }}
                  />
                </div>
              </div>
            )}

          {params.depthMode === 'ai-depth' && neuralStatus === 'error' && (
            <div
              role="status"
              className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 z-20 max-w-sm w-[calc(100%-2rem)] flex items-center gap-2 px-3 py-1.5 rounded-lg bg-amber-950/90 border border-amber-500/40 text-amber-200 text-[11px] shadow-lg backdrop-blur-sm"
            >
              <AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span className="truncate">
                AI 3D Depth unavailable — using Sculptural fallback
              </span>
            </div>
          )}

          {viewMode === '3d' && (
            <ReliefViewer3D result={result} isProcessing={isProcessing} />
          )}
          {viewMode === 'heightmap' && (
            <HeightMapViewport
              result={result}
              palette={palette}
              onPaletteChange={setPalette}
            />
          )}
          {viewMode === 'split' && <SplitCompareViewport result={result} />}
          {viewMode === 'original' && <OriginalImageViewport source={source} />}

          {/* Export Confirmation Toast */}
          {exportToast && (
            <div
              role="status"
              aria-live="polite"
              className="absolute bottom-4 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg bg-[#161b22]/95 border border-emerald-500/45 text-slate-100 text-xs shadow-2xl backdrop-blur-md"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <div className="min-w-0">
                <div className="font-medium text-emerald-300">
                  PNG Height Map Exported
                </div>
                <div className="text-[11px] font-mono-num text-slate-300 truncate max-w-sm">
                  {exportToast.filename} · {exportToast.width}×
                  {exportToast.height} · {exportToast.bitDepth}-bit ·{' '}
                  {exportToast.maxHeightMm.toFixed(2)} mm
                </div>
              </div>
              <button
                type="button"
                onClick={() => setExportToast(null)}
                className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800 cursor-pointer"
                aria-label="Dismiss notification"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </main>

        {/* Precision Control Sidebar */}
        <ControlSidebar
          params={params}
          onParamsChange={setParams}
          source={source}
          result={result}
          bitDepth={bitDepth}
          onBitDepthChange={setBitDepth}
          exportResolution={exportResolution}
          onExportResolutionChange={setExportResolution}
          onDownloadPng={handleDownloadPng}
          isExporting={isExporting}
          neuralStatus={neuralStatus}
          neuralProgress={neuralProgress}
          neuralMessage={neuralMessage}
        />
      </div>

      <DropZoneOverlay visible={isDragging} />
    </div>
  );
}
