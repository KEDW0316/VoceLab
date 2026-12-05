import { useEffect, useRef, useState } from "react";
import { Activity, Pause, Pin, Play, RotateCcw, Sparkles, TrendingUp, Waves } from "lucide-react";
import type { FormantFrame } from "@/lib/types";
import { api } from "@/lib/api";
import { loadPref, savePref } from "@/lib/storage";
import { useI18n } from "@/lib/i18n";
import { SpectrumView, type PinnedFormants } from "./SpectrumView";

interface Props {
  inputIdx: number | null;
  devicesLoaded: boolean;
  recording: boolean;
  freqs: number[];
  db: number[];
  formant: FormantFrame | null;
  showFormants: boolean;
  tractCeiling: 5000 | 5500;
  frozen: boolean;
  onShowFormantsChange: (v: boolean) => void;
  onTractCeilingChange: (v: 5000 | 5500) => void;
  onFrozenChange: (v: boolean) => void;
}

const TILTS = [0, 3, 4.5] as const;

export function SpectrumPanel({
  inputIdx,
  devicesLoaded,
  recording,
  freqs,
  db,
  formant,
  showFormants,
  tractCeiling,
  frozen,
  onShowFormantsChange,
  onTractCeilingChange,
  onFrozenChange,
}: Props) {
  const { t } = useI18n();
  const [pinned, setPinned] = useState<PinnedFormants | null>(null);
  const [showPeak, setShowPeak] = useState(() => loadPref("spec.peak") !== "0");
  const [tilt, setTilt] = useState<number>(() => {
    const raw = loadPref("spec.tilt");
    if (raw === null || raw === "") return 3;
    const v = Number(raw);
    return TILTS.includes(v as 0 | 3 | 4.5) ? v : 3;
  });
  const [peakResetSeq, setPeakResetSeq] = useState(0);
  const lastValidFormantRef = useRef<{ f1: number | null; f2: number | null }>({ f1: null, f2: null });

  useEffect(() => {
    if (formant && (formant.f1 != null || formant.f2 != null)) {
      lastValidFormantRef.current = { f1: formant.f1, f2: formant.f2 };
    }
  }, [formant]);

  useEffect(() => {
    savePref("spec.peak", showPeak ? "1" : "0");
  }, [showPeak]);

  useEffect(() => {
    savePref("spec.tilt", String(tilt));
  }, [tilt]);

  // 장치 목록이 확정된 뒤에만 모니터 스트림을 열어 초기 이중 오픈/클로즈 경합 방지
  useEffect(() => {
    if (!devicesLoaded || recording) return;
    let active = true;
    (async () => {
      await api.stop_monitor();
      if (active) await api.start_monitor(inputIdx);
    })();
    return () => {
      active = false;
      api.stop_monitor();
    };
  }, [devicesLoaded, recording, inputIdx]);

  const cycleTilt = () => {
    const idx = TILTS.indexOf(tilt as 0 | 3 | 4.5);
    setTilt(TILTS[(idx + 1) % TILTS.length]);
  };

  const togglePin = () => {
    if (pinned) {
      setPinned(null);
      return;
    }
    const src =
      formant && (formant.f1 != null || formant.f2 != null)
        ? { f1: formant.f1, f2: formant.f2 }
        : lastValidFormantRef.current;
    if (src.f1 != null || src.f2 != null) {
      setPinned({ f1: src.f1, f2: src.f2 });
    }
  };

  const isWhisperScan = showFormants && formant && !formant.voiced && formant.f1 != null;
  const activeTuning = showFormants && formant?.tuning ? formant.tuning : null;

  return (
    <div className="vl-card flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-3 py-1.5">
        <div className="flex items-center gap-2">
          <div className="vl-head">
            <Activity className="h-3.5 w-3.5 text-primary" /> {t("panel.spectrum")}
          </div>

          {activeTuning && (
            <span className="num flex items-center gap-1 rounded bg-amber-400/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
              <Sparkles className="h-2.5 w-2.5" />
              {t("spectrum.tuning", { pair: activeTuning })}
            </span>
          )}
          {isWhisperScan && (
            <span className="rounded bg-pink-500/15 px-1.5 py-0.5 text-[10px] font-medium text-pink-300">
              {t("spectrum.whisper")}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={() => onShowFormantsChange(!showFormants)}
            className={`flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${
              showFormants
                ? "border-pink-400/50 bg-pink-500/15 text-pink-300"
                : "border-border text-muted-foreground hover:bg-secondary/60"
            }`}
            title={t("spectrum.formant.title")}
          >
            <Waves className="h-3 w-3" />
            {t("spectrum.formant")}
          </button>

          {showFormants && (
            <>
              <button
                onClick={() => onTractCeilingChange(tractCeiling === 5000 ? 5500 : 5000)}
                className="rounded-md border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground transition-colors hover:bg-secondary/60 hover:text-foreground"
                title={t("spectrum.tract.title")}
              >
                {tractCeiling === 5000 ? t("spectrum.tract.male") : t("spectrum.tract.female")}
              </button>

              <button
                onClick={togglePin}
                className={`flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] transition-colors ${
                  pinned
                    ? "border-amber-400/50 bg-amber-400/15 font-medium text-amber-300"
                    : "border-border text-muted-foreground hover:bg-secondary/60 hover:text-foreground"
                }`}
                title={t("spectrum.pin.title")}
              >
                <Pin className="h-2.5 w-2.5" />
                {pinned ? t("spectrum.unpin") : t("spectrum.pin")}
              </button>
            </>
          )}

          <button
            onClick={cycleTilt}
            className="num flex items-center gap-1 rounded-md border border-border px-2 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-secondary/60 hover:text-foreground"
            title={t("spectrum.tilt.title")}
          >
            <TrendingUp className="h-3 w-3" />
            {tilt === 0 ? "Flat" : `+${tilt}dB/oct`}
          </button>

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

          <button
            onClick={() => onFrozenChange(!frozen)}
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
          freqs={freqs}
          db={db}
          formant={formant}
          showFormants={showFormants}
          pinned={pinned}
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
