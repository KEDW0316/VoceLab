import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Music2, Pause, Piano, Play, Repeat, SkipBack, SkipForward, Square, Volume2 } from "lucide-react";
import type { Scale } from "@/lib/types";
import { api, whenBackendReady } from "@/lib/api";
import { loadPref, savePref } from "@/lib/storage";
import { useI18n } from "@/lib/i18n";
import {
  SCALE_EN,
  buildSequenceLocal,
  midiToNote,
  noteToMidi,
  solfegeTokens,
  tonicDisplay,
} from "@/lib/content";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";

const NOTES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const TONICS = [2, 3, 4, 5].flatMap((o) =>
  NOTES.filter((n) => {
    if (o === 2 && ["C", "C#", "D", "D#"].includes(n)) return false; // E2부터 시작
    if (o === 5 && !["C", "C#", "D", "D#", "E"].includes(n)) return false; // E5까지
    return true;
  }).map((n) => `${n}${o}`)
);

const TEMPOS = [0.85, 1, 1.15, 1.3] as const;
const RESTS = [0.4, 0.8, 1.4] as const;

const PRESETS = [
  { key: "scales.preset.mMid", start: "A2", end: "D4" },
  { key: "scales.preset.mBridge", start: "C3", end: "F4" },
  { key: "scales.preset.fMid", start: "G3", end: "C5" },
  { key: "scales.preset.fHigh", start: "A3", end: "D5" },
] as const;

interface Props {
  guideVolume: number; // 0..120 (%)
  onGuideVolumeChange: (pct: number) => void;
}

export function ScalePractice({ guideVolume, onGuideVolumeChange }: Props) {
  const { lang, t } = useI18n();
  const [scales, setScales] = useState<Scale[]>([]);
  const [scaleKey, setScaleKey] = useState("");

  const [startTonic, setStartTonic] = useState(() => {
    const s = loadPref("scale.start");
    return s && TONICS.includes(s) ? s : "C3";
  });
  const [endTonic, setEndTonic] = useState(() => {
    const s = loadPref("scale.end");
    return s && TONICS.includes(s) ? s : "C4";
  });
  const [roundTrip, setRoundTrip] = useState(() => loadPref("scale.roundTrip") !== "0");
  const [tempo, setTempo] = useState<number>(() => {
    const raw = loadPref("scale.tempo");
    const v = raw ? Number(raw) : 1;
    return TEMPOS.includes(v as 0.85 | 1 | 1.15 | 1.3) ? v : 1;
  });
  const [restSec, setRestSec] = useState<number>(() => {
    const raw = loadPref("scale.rest");
    const v = raw ? Number(raw) : 0.8;
    return RESTS.includes(v as 0.4 | 0.8 | 1.4) ? v : 0.8;
  });
  const [withCue, setWithCue] = useState(() => loadPref("scale.cue") !== "0");

  // 연속 진행 상태: idle | playing | paused
  const [runState, setRunState] = useState<"idle" | "playing" | "paused">("idle");
  const [stepIdx, setStepIdx] = useState(0);

  const runTokenRef = useRef(0);
  const timerRef = useRef<number | null>(null);

  // 진행 중 설정을 바꿔도 다음 음부터 바로 반영되도록 최신값 참조 유지
  const scaleKeyRef = useRef(scaleKey);
  const tempoRef = useRef(tempo);
  const restRef = useRef(restSec);
  const cueRef = useRef(withCue);
  scaleKeyRef.current = scaleKey;
  tempoRef.current = tempo;
  restRef.current = restSec;
  cueRef.current = withCue;

  const sequence = useMemo(
    () => buildSequenceLocal(startTonic, endTonic, roundTrip),
    [startTonic, endTonic, roundTrip]
  );
  const seqRef = useRef(sequence);
  seqRef.current = sequence;

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      api.list_scales().then((s) => {
        if (cancelled || !s.length) return;
        setScales(s);
        setScaleKey((prev) => {
          if (prev && s.some((x) => x.key === prev)) return prev;
          const saved = loadPref("scale");
          return s.some((x) => x.key === saved) ? saved! : s[0].key;
        });
      });
    load();
    whenBackendReady().then((real) => {
      if (real) load();
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (scaleKey) savePref("scale", scaleKey);
  }, [scaleKey]);
  useEffect(() => {
    savePref("scale.start", startTonic);
  }, [startTonic]);
  useEffect(() => {
    savePref("scale.end", endTonic);
  }, [endTonic]);
  useEffect(() => {
    savePref("scale.roundTrip", roundTrip ? "1" : "0");
  }, [roundTrip]);
  useEffect(() => {
    savePref("scale.tempo", String(tempo));
  }, [tempo]);
  useEffect(() => {
    savePref("scale.rest", String(restSec));
  }, [restSec]);
  useEffect(() => {
    savePref("scale.cue", withCue ? "1" : "0");
  }, [withCue]);

  const clearTimer = () => {
    if (timerRef.current != null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const stopRun = useCallback(() => {
    runTokenRef.current += 1;
    clearTimer();
    api.stop_playback();
    setRunState("idle");
    setStepIdx(0);
  }, []);

  // 언마운트 시 타이머 정리
  useEffect(() => () => clearTimer(), []);

  const playStepAt = useCallback(async (idx: number) => {
    const seq = seqRef.current;
    if (!seq.length || idx < 0 || idx >= seq.length) {
      setRunState("idle");
      setStepIdx(0);
      return;
    }
    const token = ++runTokenRef.current;
    clearTimer();
    setStepIdx(idx);
    setRunState("playing");

    const tonic = seq[idx];
    const { duration } = await api.play_scale_step(
      scaleKeyRef.current,
      tonic,
      tempoRef.current,
      cueRef.current
    );
    if (runTokenRef.current !== token) return;

    const isLast = idx >= seq.length - 1;
    const waitMs = Math.max(150, (duration + (isLast ? 0.15 : restRef.current)) * 1000);
    timerRef.current = window.setTimeout(() => {
      if (runTokenRef.current !== token) return;
      if (isLast) {
        setRunState("idle");
        setStepIdx(0);
      } else {
        playStepAt(idx + 1);
      }
    }, waitMs);
  }, []);

  const pauseRun = useCallback(() => {
    runTokenRef.current += 1;
    clearTimer();
    api.stop_playback();
    setRunState("paused");
  }, []);

  const resumeRun = useCallback(() => {
    const safeIdx = Math.min(stepIdx, Math.max(0, seqRef.current.length - 1));
    playStepAt(safeIdx);
  }, [stepIdx, playStepAt]);

  const jumpStep = useCallback(
    (delta: number) => {
      const seq = seqRef.current;
      if (!seq.length) return;
      const next = Math.max(0, Math.min(seq.length - 1, stepIdx + delta));
      if (runState === "playing") {
        playStepAt(next);
      } else {
        setStepIdx(next);
      }
    },
    [stepIdx, runState, playStepAt]
  );

  // [ / ] 단축키: 연속 실행 중이면 이전/다음 음으로 즉시 이동, 대기 중이면 범위 전체를 반음 이동
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      if (e.key !== "[" && e.key !== "]") return;
      e.preventDefault();
      const d = e.key === "[" ? -1 : 1;
      if (runState !== "idle") {
        jumpStep(d);
      } else {
        const sIdx = TONICS.indexOf(startTonic) + d;
        const eIdx = TONICS.indexOf(endTonic) + d;
        if (sIdx >= 0 && sIdx < TONICS.length && eIdx >= 0 && eIdx < TONICS.length) {
          setStartTonic(TONICS[sIdx]);
          setEndTonic(TONICS[eIdx]);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [runState, startTonic, endTonic, jumpStep]);

  const scale = scales.find((s) => s.key === scaleKey);
  const solfege = scale?.solfege ?? "";
  const en = (s: Scale) => (lang === "en" ? SCALE_EN[s.key] : undefined);
  const nameOf = (s: Scale) => en(s)?.name ?? s.name;

  const maxOffset = scale?.max_offset ?? 7;
  const highestTonicMidi = Math.max(noteToMidi(startTonic), noteToMidi(endTonic));
  const overallPeakNote = midiToNote(highestTonicMidi + maxOffset);

  const activeTonic = sequence[Math.min(stepIdx, sequence.length - 1)] ?? startTonic;
  const activeTopNote = midiToNote(noteToMidi(activeTonic) + maxOffset);
  const prevTonic = stepIdx > 0 ? sequence[stepIdx - 1] : null;
  const isDescendingNow =
    prevTonic != null && noteToMidi(activeTonic) < noteToMidi(prevTonic);

  return (
    <div className="vl-card space-y-2 p-3">
      {/* 1. 헤더 + 가이드 볼륨 */}
      <div className="flex items-center justify-between gap-2">
        <div className="vl-head">
          <Music2 className="h-3.5 w-3.5 text-primary" />
          {t("panel.scales")}
        </div>

        <div className="flex items-center gap-1.5" title={t("scales.guideVol")}>
          <Volume2 className="h-3.5 w-3.5 text-muted-foreground" />
          <input
            type="range"
            min={0}
            max={120}
            step={5}
            value={guideVolume}
            onChange={(e) => onGuideVolumeChange(Number(e.target.value))}
            className="h-1 w-16 cursor-pointer accent-[hsl(var(--primary))]"
          />
          <span className="num w-8 text-right text-[10px] text-muted-foreground">
            {guideVolume}%
          </span>
        </div>
      </div>

      {/* 2. 스케일 종류 선택 + 솔페지/발음 요약 */}
      <div className="space-y-1.5">
        <Select
          value={scaleKey}
          onChange={(e) => {
            if (runState !== "idle") stopRun();
            setScaleKey(e.target.value);
          }}
        >
          {scales.map((s) => (
            <option key={s.key} value={s.key}>
              {nameOf(s)}
            </option>
          ))}
        </Select>

        {scale && (
          <div className="flex flex-wrap items-center gap-1 text-xs">
            {scale.glide ? (
              <span className="rounded bg-secondary px-1.5 py-0.5 text-[10px] text-foreground">
                {t("scales.glide")}
              </span>
            ) : (
              solfegeTokens(solfege, lang).map((n, i) => (
                <span
                  key={i}
                  className="num rounded bg-secondary px-1.5 py-0.5 text-[10px] text-foreground"
                >
                  {n}
                </span>
              ))
            )}
            <span className="ml-auto rounded border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground">
              {t("scales.syllable")}: {en(scale)?.syllable ?? scale.syllable}
            </span>
          </div>
        )}
      </div>

      {/* 3. 진행 범위 (시작음 ~ 끝음) + 왕복/편도 토글 + 프리셋 & 실제 최고 발성음 */}
      <div className="space-y-1.5 rounded-md bg-secondary/35 p-2">
        <div className="flex items-center gap-1.5">
          <Select
            value={startTonic}
            onChange={(e) => {
              if (runState !== "idle") stopRun();
              setStartTonic(e.target.value);
            }}
            className="h-7 flex-1 px-2 py-0 text-xs"
          >
            {TONICS.map((tn) => (
              <option key={tn} value={tn}>
                {tonicDisplay(tn, lang)}
              </option>
            ))}
          </Select>

          <span className="text-xs font-semibold text-muted-foreground">~</span>

          <Select
            value={endTonic}
            onChange={(e) => {
              if (runState !== "idle") stopRun();
              setEndTonic(e.target.value);
            }}
            className="h-7 flex-1 px-2 py-0 text-xs"
          >
            {TONICS.map((tn) => (
              <option key={tn} value={tn}>
                {tonicDisplay(tn, lang)}
              </option>
            ))}
          </Select>

          <button
            onClick={() => {
              if (runState !== "idle") stopRun();
              setRoundTrip((r) => !r);
            }}
            title={t("scales.roundTrip.title")}
            className={`flex h-7 shrink-0 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors ${
              roundTrip
                ? "border-primary/50 bg-primary/15 text-primary"
                : "border-border bg-background/50 text-muted-foreground hover:text-foreground"
            }`}
          >
            <Repeat className="h-3 w-3" />
            {roundTrip ? t("scales.roundTrip") : t("scales.oneWay")}
          </button>
        </div>

        {/* 프리셋 칩 + 실제 발성 최고음 안내 */}
        <div className="flex flex-wrap items-center justify-between gap-1">
          <div className="flex flex-wrap items-center gap-1">
            {PRESETS.map((pr) => {
              const active = startTonic === pr.start && endTonic === pr.end;
              return (
                <button
                  key={pr.key}
                  onClick={() => {
                    if (runState !== "idle") stopRun();
                    setStartTonic(pr.start);
                    setEndTonic(pr.end);
                  }}
                  className={`rounded px-1.5 py-0.5 text-[10px] transition-colors ${
                    active
                      ? "bg-primary/20 font-semibold text-primary"
                      : "bg-background/50 text-muted-foreground hover:bg-secondary hover:text-foreground"
                  }`}
                >
                  {t(pr.key)}
                </button>
              );
            })}
          </div>

          <span className="num text-[10px] text-muted-foreground">
            {t("scales.peakNote")}:{" "}
            <strong className="text-foreground">
              {tonicDisplay(overallPeakNote, lang)}
            </strong>{" "}
            · {t("scales.stepsCount", { n: sequence.length })}
          </span>
        </div>
      </div>

      {/* 4. 템포 · 숨 고르기 · 예비 화음 큐 */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
        <div className="flex items-center gap-1">
          <span className="text-muted-foreground">{t("scales.tempo")}</span>
          <div className="flex overflow-hidden rounded border border-border bg-secondary/30">
            {TEMPOS.map((tp) => (
              <button
                key={tp}
                onClick={() => setTempo(tp)}
                className={`num px-1.5 py-0.5 text-[10px] transition-colors ${
                  tempo === tp
                    ? "bg-primary/20 font-semibold text-primary"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {tp}×
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-1">
          <span className="text-muted-foreground">{t("scales.rest")}</span>
          <div className="flex overflow-hidden rounded border border-border bg-secondary/30">
            {RESTS.map((rs) => (
              <button
                key={rs}
                onClick={() => setRestSec(rs)}
                className={`num px-1.5 py-0.5 text-[10px] transition-colors ${
                  restSec === rs
                    ? "bg-primary/20 font-semibold text-primary"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {rs}s
              </button>
            ))}
          </div>
        </div>

        <button
          onClick={() => setWithCue((c) => !c)}
          title={t("scales.cue.title")}
          className={`flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
            withCue
              ? "border-primary/45 bg-primary/15 text-primary"
              : "border-border text-muted-foreground hover:text-foreground"
          }`}
        >
          <Piano className="h-3 w-3" />
          {t("scales.cue")}
        </button>
      </div>

      {/* 5. 실행 컨트롤 & 실시간 진행 상태 바 */}
      {runState === "idle" ? (
        <div className="flex items-center gap-2 pt-0.5">
          <Button
            className="h-8 flex-1 font-semibold"
            onClick={() => playStepAt(0)}
          >
            <Play className="h-3.5 w-3.5 fill-current" /> {t("scales.startRun")}
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-8 shrink-0 px-2.5 text-xs"
            onClick={() => api.play_guide_tone(scaleKey, startTonic, tempo)}
            title={t("scales.guide.title")}
          >
            ♪ {t("scales.guide")}
          </Button>
        </div>
      ) : (
        <div className="space-y-1.5 rounded-md border border-primary/35 bg-primary/10 px-2.5 py-2">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="rounded bg-primary/20 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                  {isDescendingNow ? t("scales.dirDown") : t("scales.dirUp")}
                </span>
                <span className="num truncate text-xs font-bold text-foreground">
                  {tonicDisplay(activeTonic, lang)}
                </span>
                <span className="num text-[10px] text-muted-foreground">
                  ({t("scales.topShort")} {tonicDisplay(activeTopNote, lang)})
                </span>
              </div>
            </div>

            <span className="num shrink-0 text-xs font-semibold text-primary">
              {stepIdx + 1} / {sequence.length}
            </span>
          </div>

          {/* 클릭으로 원하는 키 단계로 바로 점프 가능한 진행 바 */}
          <div
            className="h-1.5 w-full cursor-pointer overflow-hidden rounded-full bg-background/70"
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const ratio = Math.max(0, Math.min(0.999, (e.clientX - rect.left) / Math.max(1, rect.width)));
              const targetIdx = Math.floor(ratio * sequence.length);
              playStepAt(targetIdx);
            }}
          >
            <div
              className="h-full rounded-full bg-primary transition-all duration-150"
              style={{ width: `${((stepIdx + 1) / Math.max(1, sequence.length)) * 100}%` }}
            />
          </div>

          <div className="flex items-center justify-between gap-1.5 pt-0.5">
            <Button
              variant="outline"
              size="sm"
              className="h-7 px-2"
              disabled={stepIdx <= 0}
              onClick={() => jumpStep(-1)}
              title={t("scales.prevStep")}
            >
              <SkipBack className="h-3.5 w-3.5" />
            </Button>

            {runState === "playing" ? (
              <Button
                variant="outline"
                size="sm"
                className="h-7 flex-1 text-xs"
                onClick={pauseRun}
              >
                <Pause className="h-3.5 w-3.5" /> {t("scales.pause")}
              </Button>
            ) : (
              <Button size="sm" className="h-7 flex-1 text-xs" onClick={resumeRun}>
                <Play className="h-3.5 w-3.5 fill-current" /> {t("scales.resume")}
              </Button>
            )}

            <Button
              variant="outline"
              size="sm"
              className="h-7 px-2"
              disabled={stepIdx >= sequence.length - 1}
              onClick={() => jumpStep(1)}
              title={t("scales.nextStep")}
            >
              <SkipForward className="h-3.5 w-3.5" />
            </Button>

            <Button
              variant="outline"
              size="sm"
              className="h-7 px-2.5 text-xs text-danger hover:text-danger"
              onClick={stopRun}
            >
              <Square className="h-3 w-3 fill-current" /> {t("scales.stopRun")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
