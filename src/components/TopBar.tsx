import { useRef, type ChangeEvent } from 'react';
import {
  Box,
  Columns2,
  Download,
  Image as ImageIcon,
  Layers,
  Loader2,
  Mountain,
  Upload,
} from 'lucide-react';
import type { ViewMode } from '../types/relief';
import { SAMPLE_IMAGES } from '../utils/sampleImages';

export interface TopBarProps {
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
  activeSampleId: string | null;
  sourceName: string | null;
  onUploadFile: (file: File) => void;
  onSelectSample: (sampleId: string) => void;
  onDownloadPng: () => void;
  isExporting: boolean;
  canExport: boolean;
}

const VIEW_MODES: ReadonlyArray<{
  id: ViewMode;
  label: string;
  shortLabel: string;
  icon: typeof Box;
}> = [
  { id: '3d', label: '3D Relief', shortLabel: '3D', icon: Box },
  { id: 'heightmap', label: 'Height Map', shortLabel: 'Map', icon: Layers },
  { id: 'split', label: 'Split', shortLabel: 'Split', icon: Columns2 },
  { id: 'original', label: 'Original', shortLabel: 'Photo', icon: ImageIcon },
];

export function TopBar({
  viewMode,
  onViewModeChange,
  activeSampleId,
  sourceName,
  onUploadFile,
  onSelectSample,
  onDownloadPng,
  isExporting,
  canExport,
}: TopBarProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      onUploadFile(file);
    }
    event.target.value = '';
  };

  return (
    <header className="min-h-14 py-2 lg:py-0 lg:h-14 shrink-0 bg-[#161b22] border-b border-slate-800 px-3 lg:px-4 flex flex-wrap items-center justify-between gap-2 lg:gap-3 select-none">
      {/* Left: Brand */}
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="w-8 h-8 rounded-lg bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center shrink-0">
          <Mountain className="w-4 h-4 text-cyan-400" />
        </div>
        <div className="min-w-0 leading-tight">
          <div className="flex items-center gap-2">
            <h1 className="text-sm font-semibold tracking-tight text-slate-100 whitespace-nowrap">
              ReliefMap Studio
            </h1>
            {sourceName && (
              <span
                className="hidden xl:inline-block max-w-[140px] truncate text-[11px] px-1.5 py-0.5 rounded bg-slate-800/80 text-slate-400 border border-slate-700/70"
                title={sourceName}
              >
                {sourceName}
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-400 whitespace-nowrap hidden sm:block">
            Photo → 3D Relief &amp; PNG Height Map
          </p>
        </div>
      </div>

      {/* Center-Left: Upload + Desktop Sample Presets */}
      <div className="flex items-center gap-2 min-w-0">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handleFileChange}
          className="hidden"
          aria-label="Upload photo"
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 transition-colors cursor-pointer shrink-0"
        >
          <Upload className="w-3.5 h-3.5 text-cyan-400" />
          <span className="hidden sm:inline">Upload Photo</span>
          <span className="sm:hidden">Upload</span>
        </button>

        <div className="hidden md:flex items-center gap-1 bg-[#0d1117] p-1 rounded-lg border border-slate-800">
          {SAMPLE_IMAGES.map((sample) => {
            const isActive = activeSampleId === sample.id;
            return (
              <button
                key={sample.id}
                type="button"
                title={sample.description}
                onClick={() => onSelectSample(sample.id)}
                className={`px-2 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/70 border border-transparent'
                }`}
              >
                {sample.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Center-Right: View Mode Segmented Control */}
      <nav
        aria-label="Viewport mode"
        className="order-last lg:order-none w-full lg:w-auto flex items-center justify-between lg:justify-start bg-[#0d1117] p-1 rounded-lg border border-slate-800 shrink-0"
      >
        {VIEW_MODES.map(({ id, label, shortLabel, icon: Icon }) => {
          const isActive = viewMode === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onViewModeChange(id)}
              className={`flex-1 lg:flex-initial inline-flex items-center justify-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                isActive
                  ? 'bg-slate-800 text-cyan-300 shadow-sm border border-slate-700'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span className="sm:hidden">{shortLabel}</span>
              <span className="hidden sm:inline">{label}</span>
            </button>
          );
        })}
      </nav>

      {/* Mobile Sample Presets Row */}
      <div className="order-last w-full flex md:hidden items-center gap-1 bg-[#0d1117] p-1 rounded-lg border border-slate-800 overflow-x-auto">
        <span className="px-1.5 text-[10px] font-medium uppercase tracking-wider text-slate-500 shrink-0">
          Samples
        </span>
        {SAMPLE_IMAGES.map((sample) => {
          const isActive = activeSampleId === sample.id;
          return (
            <button
              key={sample.id}
              type="button"
              title={sample.description}
              onClick={() => onSelectSample(sample.id)}
              className={`flex-1 px-2 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                isActive
                  ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/70 border border-transparent'
              }`}
            >
              {sample.label}
            </button>
          );
        })}
      </div>

      {/* Right: Primary Export CTA */}
      <button
        type="button"
        onClick={onDownloadPng}
        disabled={!canExport || isExporting}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs bg-cyan-500 hover:bg-cyan-400 disabled:bg-slate-700 disabled:text-slate-400 text-slate-950 font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed shrink-0 shadow-sm"
      >
        {isExporting ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
        ) : (
          <Download className="w-3.5 h-3.5" />
        )}
        <span className="hidden sm:inline">
          {isExporting ? 'Exporting…' : 'Download PNG'}
        </span>
        <span className="sm:hidden">{isExporting ? 'Exporting…' : 'PNG'}</span>
      </button>
    </header>
  );
}
