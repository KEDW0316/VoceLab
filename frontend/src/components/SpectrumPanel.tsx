import { useEffect, useRef, useState } from "react";
import { Activity, Pause, Play, RotateCcw, TrendingUp } from "lucide-react";
import { api } from "@/lib/api";
import { loadPref, savePref } from "@/lib/storage";
import { useI18n } from "@/lib/i18n";
import { SpectrumView } from "./SpectrumView";

interface Props {
  inputIdx: number | null;
  recording: boolean;
}

const TILTS = [0, 3, 4.5] as const;

export function SpectrumPanel({ inputIdx, recording }: Props) {
  const { t } = useI18n();
  const [frozen, setFrozen] = useState(false);
  const [showPeak, setShowPeak] = useState(() => loadPref("spec.peak") !== "0");
  const [tilt, setTilt] = useState<number>(() => {
    const raw = loadPref("spec.tilt");
    if (raw === null || raw === "") return 3;
    const v = Number(raw);
    return TILTS.includes(v as 0 | 3 | 4.5) ? v : 3;
  });
  const [peakResetSeq, setPeakResetSeq] = useState(0);
  const [spec, setSpec] = useState<{ freqs: number[]; db: number[] }>({ freqs: [], db: [] });
  const timer = useRef<number | null>(null);

  useEffect(() => {
    savePref("spec.peak", showPeak ? "1" : "0");
  }, [showPeak]);

  useEffect(() => {
    savePref("spec.tilt", String(tilt));
  }, [tilt]);

  // 녹음 중이 아니면 모니터 입력을 켜서 상시 스펙트럼/음정이 흐르도록 유지
  useEffect(() => {
    if (!recording) {
      api.start_monitor(inputIdx);
      return () => {
        api.stop_monitor();
      };
    }
  }, [recording, inputIdx]);

  useEffect(() => {
    if (frozen) {
      if (timer.current) window.clearInterval(timer.current);
      return;
    }
    timer.current = window.setInterval(async () => {
      const s = await api.get_spectrum();
      if (s.freqs.length > 1) setSpec(s);
    }, 42);
    return () => {
      if (timer.current) window.clearInterval(timer.current);
    };
  }, [frozen]);

  const cycleTilt = () => {
    const idx = TILTS.indexOf(tilt as 0 | 3 | 4.5);
    setTilt(TILTS[(idx + 1) % TILTS.length]);
  };

  return (
    <div className="vl-card flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-3 py-1.5">
        <div className="vl-head">
          <Activity className="h-3.5 w-3.5 text-primary" /> {t("panel.spectrum")}
        </div>

        <div className="flex items-center gap-1.5">
          {/* 기울기 보정 (Flat / +3 / +4.5 dB/oct) */}
          <button
            onClick={cycleTilt}
            className="num flex items-center gap-1 rounded-md border border-border px-2 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-secondary/60 hover:text-foreground"
            title={t("spectrum.tilt.title")}
          >
            <TrendingUp className="h-3 w-3" />
            {tilt === 0 ? "Flat" : `+${tilt}dB/oct`}
          </button>

          {/* 피크 홀드 토글 + 리셋 */}
          <button
            onClick={() => setShowPeak((v) => !v)}
            className={`rounded-md border px-2 py-0.5 text-[11px] transition-colors ${
              showPeak
                ? "border-warning/40 bg-warning/10 text-warning"
                : "border-border text-muted-foreground hover:bg-secondary/60"
            }`}
            title={t("spectrum.peakHold.title")}
          >
            {t("spectrum.peakHold")}
          </button>

          {showPeak && (
            <button
              onClick={() => setPeakResetSeq((s) => s + 1)}
              className="rounded-md border border-border p-1 text-muted-foreground transition-colors hover:bg-secondary/60 hover:text-foreground"
              title={t("spectrum.peakReset")}
            >
              <RotateCcw className="h-3 w-3" />
            </button>
          )}

          {/* 프리즈 */}
          <button
            onClick={() => setFrozen((f) => !f)}
            className={`flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] transition-colors ${
              frozen
                ? "border-primary/50 bg-primary/15 text-primary"
                : "border-border text-muted-foreground hover:bg-secondary/60"
            }`}
            title={t("spectrum.freeze.title")}
          >
            {frozen ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
            {frozen ? t("spectrum.resume") : t("spectrum.freeze")}
          </button>
        </div>
      </div>

      <div className="relative min-h-0 flex-1">
        <SpectrumView
          freqs={spec.freqs}
          db={spec.db}
          tiltDbPerOct={tilt}
          showPeakHold={showPeak}
          peakResetSeq={peakResetSeq}
          frozen={frozen}
        />
        {frozen && (
          <span className="pointer-events-none absolute right-2.5 top-2 rounded bg-primary/20 px-2 py-0.5 text-[10px] font-medium text-primary">
            ❚❚ {t("spectrum.frozen")}
          </span>
        )}
      </div>
    </div>
  );
}
