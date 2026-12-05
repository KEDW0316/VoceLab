import { useEffect, useRef, useState } from "react";
import { Activity, Pause, Pin, Play, RotateCcw, Sparkles, TrendingUp, Waves } from "lucide-react";
import type { FormantFrame } from "@/lib/types";
import { api } from "@/lib/api";
import { loadPref, savePref } from "@/lib/storage";
import { useI18n } from "@/lib/i18n";
import { SpectrumView, type PinnedFormants } from "./SpectrumView";

interface Props {
  inputIdx: number | null;
  recording: boolean;
}

const TILTS = [0, 3, 4.5] as const;

export function SpectrumPanel({ inputIdx, recording }: Props) {
  const { t } = useI18n();
  const [frozen, setFrozen] = useState(false);
  const [showFormants, setShowFormants] = useState(() => loadPref("spec.formants") !== "0");
  const [tractCeiling, setTractCeiling] = useState<5000 | 5500>(() =>
    loadPref("spec.tract") === "5500" ? 5500 : 5000
  );
  const [pinned, setPinned] = useState<PinnedFormants | null>(null);

  const [showPeak, setShowPeak] = useState(() => loadPref("spec.peak") !== "0");
  const [tilt, setTilt] = useState<number>(() => {
    const raw = loadPref("spec.tilt");
    if (raw === null || raw === "") return 3;
    const v = Number(raw);
    return TILTS.includes(v as 0 | 3 | 4.5) ? v : 3;
  });
  const [peakResetSeq, setPeakResetSeq] = useState(0);
  const [spec, setSpec] = useState<{ freqs: number[]; db: number[] }>({ freqs: [], db: [] });
  const [formant, setFormant] = useState<FormantFrame | null>(null);
  const lastValidFormantRef = useRef<{ f1: number | null; f2: number | null }>({ f1: null, f2: null });

  const specTimer = useRef<number | null>(null);
  const formantTimer = useRef<number | null>(null);

  useEffect(() => {
    savePref("spec.formants", showFormants ? "1" : "0");
  }, [showFormants]);

  useEffect(() => {
    savePref("spec.tract", String(tractCeiling));
  }, [tractCeiling]);

  useEffect(() => {
    savePref("spec.peak", showPeak ? "1" : "0");
  }, [showPeak]);

  useEffect(() => {
    savePref("spec.tilt", String(tilt));
  }, [tilt]);

  useEffect(() => {
    if (!recording) {
      api.start_monitor(inputIdx);
      return () => {
        api.stop_monitor();
      };
    }
  }, [recording, inputIdx]);

  // RTA 스펙트럼 폴링 (~24fps)
  useEffect(() => {
    if (frozen) {
      if (specTimer.current) window.clearInterval(specTimer.current);
      return;
    }
    specTimer.current = window.setInterval(async () => {
      const s = await api.get_spectrum();
      if (s.freqs.length > 1) setSpec(s);
    }, 42);
    return () => {
      if (specTimer.current) window.clearInterval(specTimer.current);
    };
  }, [frozen]);

  // 포먼트 & 성도 공명 포락선 폴링 (켜져 있을 때만 ~13fps)
  useEffect(() => {
    if (frozen || !showFormants) {
      if (formantTimer.current) window.clearInterval(formantTimer.current);
      return;
    }
    formantTimer.current = window.setInterval(async () => {
      const f = await api.get_formants(tractCeiling);
      setFormant(f);
      if (f.f1 != null || f.f2 != null) {
        lastValidFormantRef.current = { f1: f.f1, f2: f.f2 };
      }
    }, 75);
    return () => {
      if (formantTimer.current) window.clearInterval(formantTimer.current);
    };
  }, [frozen, showFormants, tractCeiling]);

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

          {/* 실시간 배음-포먼트 동조 또는 속삭임 스캔 상태 배지 */}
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
          {/* 포먼트 찾기 ON/OFF */}
          <button
            onClick={() => setShowFormants((v) => !v)}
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

          {/* 성도 기준(남성 5.0kHz / 여성 5.5kHz) + 포먼트 고정 핀 */}
          {showFormants && (
            <>
              <button
                onClick={() => setTractCeiling((c) => (c === 5000 ? 5500 : 5000))}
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

          {/* 기울기 보정 */}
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
