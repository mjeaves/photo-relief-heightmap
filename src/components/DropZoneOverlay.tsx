import { UploadCloud } from 'lucide-react';

export interface DropZoneOverlayProps {
  visible: boolean;
}

export function DropZoneOverlay({ visible }: DropZoneOverlayProps) {
  if (!visible) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0d1117]/85 backdrop-blur-sm flex items-center justify-center p-6 pointer-events-none"
      role="status"
      aria-live="polite"
    >
      <div className="w-full max-w-md rounded-2xl border-2 border-dashed border-cyan-400/80 bg-[#161b22]/95 px-8 py-10 text-center shadow-2xl">
        <div className="mx-auto mb-4 w-14 h-14 rounded-2xl bg-cyan-500/15 border border-cyan-400/40 flex items-center justify-center">
          <UploadCloud className="w-7 h-7 text-cyan-300" />
        </div>
        <h2 className="text-base font-semibold text-slate-100">
          Drop image to generate relief height map
        </h2>
        <p className="mt-1.5 text-xs text-slate-400">
          Supports PNG, JPEG, WebP, and SVG files — or paste directly with Ctrl+V
        </p>
      </div>
    </div>
  );
}
