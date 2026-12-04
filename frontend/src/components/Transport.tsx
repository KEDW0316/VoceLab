import { Circle, Play, RotateCcw, Sparkles, Square, Volume2, VolumeX } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { LevelMeter } from "./LevelMeter";

interface Props {
  recording: boolean;
  playing: boolean;
  canPlay: boolean;
  autoPlay: boolean;
  loop: boolean;
  volume: number; // 0..200 (%)
  muted: boolean;
  autoLevel: boolean;
  speed: number; // 1 | 0.75 | 0.5
  rms: number;
  peak: number;
  elapsed: number;
  onRecordToggle: () => void;
  onPlay: () => void;
  onStop: () => void;
  onAutoPlayChange: (v: boolean) => void;
  onLoopChange: (v: boolean) => void;
  onVolumeChange: (pct: number) => void;
  onMuteToggle: () => void;
  onAutoLevelChange: (v: boolean) => void;
  onSpeedChange: (spd: number) => void;
}

const SPEEDS = [1, 0.75, 0.5] as const;

function fmt(s: number) {
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  const tenth = Math.floor((s % 1) * 10);
  return `${m}:${sec.toString().padStart(2, "0")}.${tenth}`;
}

export function Transport({
  recording,
  playing,
  canPlay,
  autoPlay,
  loop,
  volume,
  muted,
  autoLevel,
  speed,
  rms,
  peak,
  elapsed,
  onRecordToggle,
  onPlay,
  onStop,
  onAutoPlayChange,
  onLoopChange,
  onVolumeChange,
  onMuteToggle,
  onAutoLevelChange,
  onSpeedChange,
}: Props) {
  const { t } = useI18n();
  const clipping = peak >= 0.96;
  const peakDb = peak > 1e-4 ? (20 * Math.log10(peak)).toFixed(0) : "−∞";

  return (
    <div className="vl-card space-y-3 px-3.5 py-3">
      {/* 입력 dBFS 레벨미터 */}
      <div className="flex items-center gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">IN</span>
        <div className="flex-1">
          <LevelMeter rms={rms} peak={peak} />
        </div>
        {recording ? (
          <span className="num min-w-[48px] text-right text-xs font-semibold text-danger">
            {fmt(elapsed)}
          </span>
        ) : clipping ? (
          <span className="rounded bg-danger/20 px-1.5 py-0.5 text-[10px] font-semibold text-danger">
            {t("meter.clip")}
          </span>
        ) : (
          <span className="num min-w-[42px] text-right text-[11px] text-muted-foreground">
            {peakDb} dB
          </span>
        )}
      </div>

      {/* 메인 녹음 / 재생 버튼 + 즉시재생·반복재생 토글 */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          {/* 녹음 (Space) */}
          <button
            onClick={onRecordToggle}
            className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-full border-2 transition-all active:scale-95 ${
              recording
                ? "border-danger bg-danger/20 shadow-[0_0_16px_rgba(239,68,68,0.35)]"
                : "border-danger/75 bg-danger/90 hover:bg-danger"
            }`}
            title={recording ? t("transport.record.stop.title") : t("transport.record.start.title")}
          >
            {recording ? (
              <Square className="h-5 w-5 fill-danger text-danger" />
            ) : (
              <Circle className="h-6 w-6 fill-white text-white" />
            )}
          </button>

          {/* 재생 / 정지 (Enter) */}
          <button
            onClick={playing ? onStop : onPlay}
            disabled={!canPlay}
            className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-full border-2 transition-all active:scale-95 disabled:opacity-30 ${
              playing
                ? "border-primary bg-primary/20"
                : "border-primary/75 bg-primary/90 text-primary-foreground hover:bg-primary"
            }`}
            title={t("transport.play.title")}
          >
            {playing ? (
              <Square className="h-5 w-5 fill-primary text-primary" />
            ) : (
              <Play className="ml-0.5 h-6 w-6 fill-current" />
            )}
          </button>
        </div>

        {/* 우측: 즉시재생 / 반복재생 / 배속 */}
        <div className="flex flex-1 flex-col gap-1.5">
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => onAutoPlayChange(!autoPlay)}
              className={`flex-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                autoPlay
                  ? "border-primary/50 bg-primary/15 text-primary"
                  : "border-border text-muted-foreground hover:bg-secondary/60"
              }`}
              title={t("transport.autoplay.title")}
            >
              ▶ {t("transport.autoplay")}
            </button>
            <button
              onClick={() => onLoopChange(!loop)}
              className={`flex flex-1 items-center justify-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                loop
                  ? "border-primary/50 bg-primary/15 text-primary"
                  : "border-border text-muted-foreground hover:bg-secondary/60"
              }`}
              title={t("transport.loop.title")}
            >
              <RotateCcw className="h-3 w-3" />
              {t("transport.loop")}
            </button>
          </div>

          {/* 배속 선택 (음정 유지) */}
          <div className="flex items-center gap-1" title={t("transport.speed.title")}>
            <span className="mr-0.5 text-[11px] text-muted-foreground">{t("transport.speed")}</span>
            <div className="grid flex-1 grid-cols-3 overflow-hidden rounded-md border border-border bg-secondary/30">
              {SPEEDS.map((spd) => (
                <button
                  key={spd}
                  onClick={() => onSpeedChange(spd)}
                  className={`num py-0.5 text-[11px] transition-colors ${
                    speed === spd
                      ? "bg-primary/20 font-semibold text-primary"
                      : "text-muted-foreground hover:bg-secondary/70 hover:text-foreground"
                  }`}
                >
                  {spd}×
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* 볼륨 슬라이더 (0~200%) + 작은 소리 자동 보정 */}
      <div className="flex items-center gap-2 border-t border-white/[0.06] pt-2.5">
        <button
          onClick={onMuteToggle}
          className="rounded p-1 text-muted-foreground transition-colors hover:bg-secondary/60 hover:text-foreground"
          title={t("transport.volume")}
        >
          {muted || volume === 0 ? (
            <VolumeX className="h-4 w-4 text-danger" />
          ) : (
            <Volume2 className="h-4 w-4 text-primary" />
          )}
        </button>

        <input
          type="range"
          min={0}
          max={200}
          step={5}
          value={muted ? 0 : volume}
          onChange={(e) => onVolumeChange(Number(e.target.value))}
          onDoubleClick={() => onVolumeChange(100)}
          title={t("transport.volume.reset")}
          className="h-1.5 flex-1 cursor-pointer accent-[hsl(var(--primary))]"
        />

        <span
          onDoubleClick={() => onVolumeChange(100)}
          title={t("transport.volume.reset")}
          className="num w-10 cursor-pointer text-right text-[11px] text-foreground/90"
        >
          {muted ? "0%" : `${volume}%`}
        </span>

        <button
          onClick={() => onAutoLevelChange(!autoLevel)}
          className={`flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] transition-colors ${
            autoLevel
              ? "border-primary/50 bg-primary/15 text-primary"
              : "border-border text-muted-foreground hover:bg-secondary/60"
          }`}
          title={t("transport.autolevel.title")}
        >
          <Sparkles className="h-3 w-3" />
          {t("transport.autolevel")}
        </button>
      </div>
    </div>
  );
}
