interface Props {
  rms: number; // 선형 RMS 0..1
  peak?: number; // 선형 Peak 0..1
  segments?: number;
}

const MIN_DB = -54;

function ampToNorm(amp: number): number {
  if (amp <= 1e-5) return 0;
  const db = 20 * Math.log10(Math.min(1, amp));
  return Math.max(0, Math.min(1, (db - MIN_DB) / -MIN_DB));
}

// 실제 DAW 스타일 로그(dBFS) 스케일 입력 레벨 미터 (-54 ~ 0 dBFS + 피크 홀드)
export function LevelMeter({ rms, peak = 0, segments = 30 }: Props) {
  const rmsLit = Math.round(ampToNorm(rms) * segments);
  const peakIdx = peak > 0.002 ? Math.min(segments - 1, Math.floor(ampToNorm(peak) * segments)) : -1;

  return (
    <div className="flex h-3 items-center gap-[2px]">
      {Array.from({ length: segments }).map((_, i) => {
        const frac = i / segments;
        const on = i < rmsLit || i === peakIdx;
        const isPeakOnly = i >= rmsLit && i === peakIdx;
        // -54..0 dB 기준: 0.72 ≈ -15dB (노란색 진입), 0.90 ≈ -5dB (빨간색 헤드룸 경고)
        const color =
          frac >= 0.9
            ? "var(--level-high)"
            : frac >= 0.72
              ? "var(--level-mid)"
              : "var(--level-low)";
        return (
          <div
            key={i}
            className="h-full flex-1 rounded-[1px] transition-opacity duration-75"
            style={{
              background: `hsl(${color})`,
              opacity: on ? (isPeakOnly ? 0.85 : 1) : 0.12,
              boxShadow: on && !isPeakOnly ? `0 0 5px hsl(${color} / 0.5)` : "none",
            }}
          />
        );
      })}
    </div>
  );
}
