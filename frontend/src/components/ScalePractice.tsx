import { useCallback, useEffect, useState } from "react";
import { ChevronDown, ChevronUp, Music2, Play, Volume2 } from "lucide-react";
import type { Scale } from "@/lib/types";
import { api, whenBackendReady } from "@/lib/api";
import { loadPref, savePref } from "@/lib/storage";
import { useI18n } from "@/lib/i18n";
import { SCALE_EN, solfegeTokens, tonicDisplay } from "@/lib/content";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";

const NOTES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const TONICS = [2, 3, 4, 5].flatMap((o) =>
  NOTES.filter((n) => !(o === 5 && n !== "C" && n !== "D" && n !== "E")).map((n) => `${n}${o}`)
);

interface Props {
  guideVolume: number; // 0..120 (%)
  onGuideVolumeChange: (pct: number) => void;
}

export function ScalePractice({ guideVolume, onGuideVolumeChange }: Props) {
  const { lang, t } = useI18n();
  const [scales, setScales] = useState<Scale[]>([]);
  const [scaleKey, setScaleKey] = useState("");
  const [tonic, setTonic] = useState(() => {
    const saved = loadPref("tonic");
    return saved && TONICS.includes(saved) ? saved : "C4";
  });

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
    savePref("tonic", tonic);
  }, [tonic]);

  const transpose = useCallback(
    (d: number) => {
      const idx = TONICS.indexOf(tonic);
      const next = (idx === -1 ? TONICS.indexOf("C4") : idx) + d;
      if (next >= 0 && next < TONICS.length) setTonic(TONICS[next]);
    },
    [tonic]
  );

  // [ / ] 단축키로 스케일 키 반음 내림/올림
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      if (e.key === "[") {
        e.preventDefault();
        transpose(-1);
      } else if (e.key === "]") {
        e.preventDefault();
        transpose(1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [transpose]);

  const scale = scales.find((s) => s.key === scaleKey);
  const solfege = scale?.solfege ?? "";
  const en = (s: Scale) => (lang === "en" ? SCALE_EN[s.key] : undefined);
  const nameOf = (s: Scale) => en(s)?.name ?? s.name;

  return (
    <div className="vl-card space-y-2.5 p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="vl-head">
          <Music2 className="h-3.5 w-3.5 text-primary" />
          {t("panel.scales")}
        </div>

        {/* 가이드 톤 전용 볼륨 슬라이더 */}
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
          <span className="num w-8 text-right text-[10px] text-muted-foreground">{guideVolume}%</span>
        </div>
      </div>

      <div className="space-y-1.5">
        <Select value={scaleKey} onChange={(e) => setScaleKey(e.target.value)}>
          {scales.map((s) => (
            <option key={s.key} value={s.key}>
              {nameOf(s)}
            </option>
          ))}
        </Select>

        <div className="flex items-center justify-between gap-2">
          {/* 키 트랜스포즈 */}
          <div className="flex flex-1 items-center justify-between rounded-md bg-secondary/60 px-1.5 py-0.5">
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              onClick={() => transpose(-1)}
              title={t("scales.transpose.down")}
            >
              <ChevronDown className="h-4 w-4" />
            </Button>
            <span className="num px-1 text-center text-xs font-semibold text-foreground">
              {tonicDisplay(tonic, lang)}
            </span>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              onClick={() => transpose(1)}
              title={t("scales.transpose.up")}
            >
              <ChevronUp className="h-4 w-4" />
            </Button>
          </div>

          <Button
            size="sm"
            className="h-8 shrink-0 px-3"
            onClick={() => api.play_guide_tone(scaleKey, tonic)}
          >
            <Play className="h-3.5 w-3.5 fill-current" /> {t("scales.guide")}
          </Button>
        </div>
      </div>

      {scale && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          <div className="flex flex-wrap items-center gap-1">
            {scale.glide ? (
              <span className="rounded bg-secondary px-1.5 py-0.5 text-[11px] text-foreground">
                {t("scales.glide")}
              </span>
            ) : (
              solfegeTokens(solfege, lang).map((n, i) => (
                <span key={i} className="num rounded bg-secondary px-1.5 py-0.5 text-[11px] text-foreground">
                  {n}
                </span>
              ))
            )}
          </div>
          <span className="rounded border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground">
            {t("scales.syllable")}: {en(scale)?.syllable ?? scale.syllable}
          </span>
        </div>
      )}
    </div>
  );
}
