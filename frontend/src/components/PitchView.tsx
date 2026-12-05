import { Music4 } from "lucide-react";
import type { PitchState } from "@/lib/types";
import { useI18n } from "@/lib/i18n";
import { pitchDisplay } from "@/lib/content";

interface Props {
  pitch: PitchState;
}

// 하단 스튜디오 음정 튜너 스트립: 큰 음이름(한국식 2옥 라 / 과학식 A4) + 시각적 센트 바(-50..0..+50)
export function PitchView({ pitch: p }: Props) {
  const { lang, t } = useI18n();

  const has = p.hz != null;
  const cents = Math.max(-50, Math.min(50, p.cents ?? 0));
  const absCents = Math.abs(cents);
  const inTune = absCents <= 10;
  const centColor = inTune
    ? "hsl(var(--success))"
    : absCents <= 25
      ? "hsl(var(--warning))"
      : "hsl(var(--danger))";
  const { oct, name } = pitchDisplay(p.note ?? "", p.octave ?? 0, lang);

  return (
    <div className="vl-card flex h-[86px] shrink-0 items-center gap-5 px-4 py-2.5">
      <div className="flex shrink-0 items-center gap-1.5 text-xs font-semibold text-muted-foreground">
        <Music4 className="h-3.5 w-3.5 text-primary" />
        {t("panel.pitch")}
      </div>

      {has ? (
        <>
          <div className="num flex min-w-[148px] items-baseline gap-1.5">
            {lang === "ko" ? (
              <>
                <span className="text-xl font-medium text-muted-foreground">{oct}</span>
                <span className="text-4xl font-bold leading-none text-foreground">{name}</span>
                <span className="ml-1 text-xs text-muted-foreground">
                  ({p.note}
                  {p.octave})
                </span>
              </>
            ) : (
              <>
                <span className="text-4xl font-bold leading-none text-foreground">{name}</span>
                <span className="text-xl font-medium text-muted-foreground">{oct}</span>
              </>
            )}
          </div>

          <div className="flex flex-1 flex-col gap-1">
            <div className="relative h-3 w-full overflow-hidden rounded-full bg-secondary/80">
              <div className="absolute inset-y-0 left-[40%] right-[40%] bg-emerald-500/10" />
              <div className="absolute inset-y-0 left-1/2 w-[1.5px] -translate-x-1/2 bg-white/50" />

              <div
                className="absolute inset-y-0.5 rounded-full transition-all duration-75"
                style={{
                  left: cents >= 0 ? "50%" : `${50 + cents}%`,
                  width: `${Math.max(1.2, Math.abs(cents))}%`,
                  background: centColor,
                }}
              />
            </div>
            <div className="num flex justify-between text-[10px] text-muted-foreground/60">
              <span>−50¢</span>
              <span style={{ color: inTune ? centColor : undefined }}>
                {inTune ? `● ${t("pitch.inTune")}` : "0"}
              </span>
              <span>+50¢</span>
            </div>
          </div>

          <div className="num flex min-w-[116px] flex-col items-end">
            <span className="text-base font-semibold" style={{ color: centColor }}>
              {(p.cents ?? 0) > 0 ? `+${p.cents}` : p.cents} {t("pitch.cents")}
            </span>
            <span className="text-xs text-muted-foreground">{p.hz?.toFixed(1)} Hz</span>
          </div>
        </>
      ) : (
        <div className="flex flex-1 items-center justify-center text-xs text-muted-foreground/70">
          {t("pitch.empty")}
        </div>
      )}
    </div>
  );
}
