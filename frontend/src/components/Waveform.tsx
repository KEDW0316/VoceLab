import { useEffect, useRef, useState } from "react";
import { AudioLines } from "lucide-react";
import { useI18n } from "@/lib/i18n";

interface Props {
  data: number[]; // 진폭 엔벨로프 0..1
  duration: number; // 초
  startSec: number; // 재생 시작 마커 위치(초)
  regionEndSec: number | null; // A–B 구간 끝(초), 없으면 null
  playing: boolean;
  loop: boolean;
  speed: number;
  onSeek: (sec: number) => void;
  onSelectRegion: (startSec: number, endSec: number | null) => void;
}

export function Waveform({
  data,
  duration,
  startSec,
  regionEndSec,
  playing,
  loop,
  speed,
  onSeek,
  onSelectRegion,
}: Props) {
  const { t } = useI18n();
  const ref = useRef<HTMLCanvasElement>(null);
  const raf = useRef<number | null>(null);
  const dragStartRef = useRef<number | null>(null);
  const [dragRange, setDragRange] = useState<[number, number] | null>(null);

  const activeStart = dragRange ? Math.min(dragRange[0], dragRange[1]) : startSec;
  const activeEnd = dragRange ? Math.max(dragRange[0], dragRange[1]) : regionEndSec;
  const hasRegion = activeEnd != null && activeEnd - activeStart >= 0.08;

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d")!;

    const draw = (cursorSec: number | null) => {
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (w <= 0 || h <= 0) return;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const mid = h / 2;

      // A–B 선택 구간 하이라이트 배경
      if (duration > 0 && hasRegion && activeEnd != null) {
        const x1 = (activeStart / duration) * w;
        const x2 = (activeEnd / duration) * w;
        ctx.fillStyle = "rgba(45, 212, 191, 0.12)";
        ctx.fillRect(x1, 0, Math.max(2, x2 - x1), h);
      }

      // 중앙 기준선
      ctx.strokeStyle = "rgba(255,255,255,0.06)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, mid);
      ctx.lineTo(w, mid);
      ctx.stroke();

      // 파형 렌더링 (고밀도 대칭 엔벨로프 + 상하단 외곽 하이라이트)
      if (data.length) {
        const n = data.length;
        const grad = ctx.createLinearGradient(0, 0, 0, h);
        grad.addColorStop(0, "rgba(94, 234, 212, 0.92)");
        grad.addColorStop(0.5, "rgba(20, 184, 166, 0.42)");
        grad.addColorStop(1, "rgba(94, 234, 212, 0.92)");
        ctx.fillStyle = grad;

        ctx.beginPath();
        ctx.moveTo(0, mid);
        for (let x = 0; x < w; x++) {
          const v = data[Math.min(Math.floor((x / w) * n), n - 1)];
          ctx.lineTo(x, mid - v * mid * 0.9);
        }
        for (let x = w - 1; x >= 0; x--) {
          const v = data[Math.min(Math.floor((x / w) * n), n - 1)];
          ctx.lineTo(x, mid + v * mid * 0.9);
        }
        ctx.closePath();
        ctx.fill();
      }

      if (duration > 0) {
        // 시간 눈금 (초 단위)
        const step = duration <= 4 ? 0.5 : duration <= 12 ? 1 : duration <= 30 ? 2 : 5;
        ctx.font = "9px ui-monospace, SFMono-Regular, Consolas, monospace";
        ctx.fillStyle = "rgba(203, 213, 225, 0.35)";
        for (let tSec = step; tSec < duration - step * 0.25; tSec += step) {
          const tx = (tSec / duration) * w;
          ctx.fillRect(tx, h - 5, 1, 5);
          ctx.fillText(`${Number.isInteger(tSec) ? tSec : tSec.toFixed(1)}s`, tx + 3, h - 4);
        }

        // A–B 구간 경계선 또는 단일 시작 마커
        const mx = (activeStart / duration) * w;
        ctx.strokeStyle = hasRegion ? "rgba(94, 234, 212, 0.85)" : "rgba(255,255,255,0.4)";
        ctx.lineWidth = hasRegion ? 1.5 : 1;
        ctx.beginPath();
        ctx.moveTo(mx, 0);
        ctx.lineTo(mx, h);
        if (hasRegion && activeEnd != null) {
          const ex = (activeEnd / duration) * w;
          ctx.moveTo(ex, 0);
          ctx.lineTo(ex, h);
        }
        ctx.stroke();

        // 실시간 재생 헤드
        if (cursorSec != null) {
          const cx = (cursorSec / duration) * w;
          ctx.strokeStyle = "rgba(251, 191, 36, 0.95)";
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(cx, 0);
          ctx.lineTo(cx, h);
          ctx.stroke();
        }
      }
    };

    if (playing && duration > 0) {
      const t0 = performance.now();
      const endBound = regionEndSec != null && regionEndSec > startSec + 0.05 ? regionEndSec : duration;
      const span = Math.max(0.05, endBound - startSec);
      const tick = () => {
        const audioElapsed = ((performance.now() - t0) / 1000) * speed;
        let pos = startSec + audioElapsed;
        if (pos >= endBound) {
          if (loop) {
            pos = regionEndSec != null ? startSec + (audioElapsed % span) : (startSec + audioElapsed) % duration;
          } else {
            pos = endBound;
          }
        }
        draw(pos);
        raf.current = requestAnimationFrame(tick);
      };
      raf.current = requestAnimationFrame(tick);
      return () => {
        if (raf.current) cancelAnimationFrame(raf.current);
      };
    }
    draw(null);
  }, [data, duration, startSec, regionEndSec, activeStart, activeEnd, hasRegion, playing, loop, speed]);

  const secAt = (clientX: number, el: HTMLDivElement) => {
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    return ratio * duration;
  };

  const onMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!duration || e.button !== 0) return;
    const s = secAt(e.clientX, e.currentTarget);
    dragStartRef.current = s;
    setDragRange([s, s]);
  };

  const onMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (dragStartRef.current == null || !duration) return;
    const s = secAt(e.clientX, e.currentTarget);
    setDragRange([dragStartRef.current, s]);
  };

  const finishGesture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (dragStartRef.current == null || !duration) return;
    const s0 = dragStartRef.current;
    const s1 = secAt(e.clientX, e.currentTarget);
    dragStartRef.current = null;
    setDragRange(null);

    const lo = Math.min(s0, s1);
    const hi = Math.max(s0, s1);
    if (hi - lo >= 0.12) {
      onSelectRegion(lo, hi);
    } else {
      onSeek(lo);
    }
  };

  return (
    <div
      className="relative h-full w-full select-none cursor-pointer"
      onMouseDown={onMouseDown}
      onMouseMove={onMouseMove}
      onMouseUp={finishGesture}
      onMouseLeave={(e) => {
        if (dragStartRef.current != null) finishGesture(e);
      }}
      title={t("waveform.seek.title")}
    >
      <canvas ref={ref} className="h-full w-full" />
      {!data.length && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1 text-muted-foreground/45">
          <AudioLines className="h-6 w-6" />
          <span className="text-xs">{t("waveform.empty")}</span>
        </div>
      )}
    </div>
  );
}
