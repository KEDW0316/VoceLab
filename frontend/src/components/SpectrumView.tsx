import { useEffect, useRef, useState } from "react";
import { Activity } from "lucide-react";
import type { FormantFrame } from "@/lib/types";
import { useI18n } from "@/lib/i18n";
import { freqToNoteLabel, freqToShortNote } from "@/lib/content";

export interface PinnedFormants {
  f1: number | null;
  f2: number | null;
}

interface Props {
  freqs: number[];
  db: number[]; // 절대 dBFS (≈0..-100)
  formant?: FormantFrame | null;
  showFormants?: boolean;
  pinned?: PinnedFormants | null;
  tiltDbPerOct?: number; // 0 | 3 | 4.5
  showPeakHold?: boolean;
  peakResetSeq?: number;
  frozen?: boolean;
}

const MAJOR_FREQS = [60, 100, 200, 500, 1000, 2000, 3000, 5000, 10000, 16000];
const MINOR_FREQS = [
  70, 80, 90, 300, 400, 600, 700, 800, 900,
  1500, 2500, 4000, 6000, 7000, 8000, 9000, 12000, 14000,
];
const GRID_DB = [-12, -24, -36, -48, -60, -72, -84];
const TOP_DB = 3;
const FLOOR_DB = -92;

function fmtHz(f: number): string {
  if (f >= 1000) {
    const k = f / 1000;
    return Number.isInteger(k) ? `${k}k` : `${k.toFixed(1)}k`;
  }
  return `${Math.round(f)}`;
}

function fmtCompactHz(f: number): string {
  return f >= 1000 ? `${(f / 1000).toFixed(2)}k` : `${Math.round(f)}`;
}

// 프로급 연속 RTA + 성도 공명 포락선(LPC) + F1/F2/F3 마커 & 배음(H1~H5) 동조 시각화
export function SpectrumView({
  freqs,
  db,
  formant = null,
  showFormants = true,
  pinned = null,
  tiltDbPerOct = 3,
  showPeakHold = true,
  peakResetSeq = 0,
  frozen = false,
}: Props) {
  const { lang, t } = useI18n();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const smoothRef = useRef<Float32Array | null>(null);
  const peakRef = useRef<Float32Array | null>(null);
  const envSmoothRef = useRef<Float32Array | null>(null);
  const fSmoothRef = useRef<{ f1: number | null; f2: number | null; f3: number | null; hold: number }>({
    f1: null,
    f2: null,
    f3: null,
    hold: 0,
  });

  const latestRef = useRef<{ freqs: number[]; db: number[]; formant: FormantFrame | null }>({
    freqs: [],
    db: [],
    formant: null,
  });
  const hoverRef = useRef<{ x: number; y: number } | null>(null);
  const [, forceHoverTick] = useState(0);

  useEffect(() => {
    latestRef.current = { freqs, db, formant };
  }, [freqs, db, formant]);

  useEffect(() => {
    peakRef.current = null;
  }, [peakResetSeq, tiltDbPerOct]);

  useEffect(() => {
    let raf = 0;

    const render = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (w <= 0 || h <= 0) {
        raf = requestAnimationFrame(render);
        return;
      }
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }

      const ctx = canvas.getContext("2d")!;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, "rgba(10, 14, 22, 0.55)");
      bg.addColorStop(1, "rgba(8, 11, 17, 0.85)");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      const cur = latestRef.current;
      const fmin = cur.freqs.length >= 2 ? cur.freqs[0] : 50;
      const fmax = cur.freqs.length >= 2 ? cur.freqs[cur.freqs.length - 1] : 16000;
      const lmin = Math.log10(fmin);
      const lmax = Math.log10(fmax);

      const padTop = 22;
      const padBottom = 18;
      const bottomY = h - padBottom;
      const plotH = Math.max(20, h - padTop - padBottom);

      const xOf = (f: number) => ((Math.log10(f) - lmin) / (lmax - lmin)) * w;
      const freqAtX = (x: number) =>
        Math.pow(10, lmin + (Math.max(0, Math.min(w, x)) / w) * (lmax - lmin));
      const yOf = (valDb: number) => {
        const clamped = Math.max(FLOOR_DB, Math.min(TOP_DB, valDb));
        return padTop + ((TOP_DB - clamped) / (TOP_DB - FLOOR_DB)) * plotH;
      };
      const dbAtY = (y: number) => {
        const rel = (y - padTop) / plotH;
        return TOP_DB - Math.max(0, Math.min(1, rel)) * (TOP_DB - FLOOR_DB);
      };

      // 상단 보컬 공명 대역 가이드
      const zones = [
        { lo: 80, hi: 350, label: t("spectrum.zone.low"), color: "rgba(56, 189, 248, 0.04)" },
        { lo: 350, hi: 1800, label: t("spectrum.zone.vowel"), color: "rgba(45, 212, 191, 0.025)" },
        { lo: 2400, hi: 4200, label: t("spectrum.zone.ring"), color: "rgba(45, 212, 191, 0.07)" },
        { lo: 7500, hi: 16000, label: t("spectrum.zone.air"), color: "rgba(148, 163, 184, 0.03)" },
      ];
      ctx.font = "10px system-ui, -apple-system, sans-serif";
      for (const z of zones) {
        const x1 = Math.max(0, xOf(Math.max(fmin, z.lo)));
        const x2 = Math.min(w, xOf(Math.min(fmax, z.hi)));
        if (x2 - x1 > 36) {
          ctx.fillStyle = z.color;
          ctx.fillRect(x1, 0, x2 - x1, bottomY);
          ctx.fillStyle = "rgba(203, 213, 225, 0.32)";
          ctx.fillText(z.label, x1 + 5, 13);
        }
      }

      // 보조 로그 눈금선
      ctx.strokeStyle = "rgba(255, 255, 255, 0.025)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const mf of MINOR_FREQS) {
        if (mf <= fmin || mf >= fmax) continue;
        const x = Math.round(xOf(mf)) + 0.5;
        ctx.moveTo(x, padTop);
        ctx.lineTo(x, bottomY);
      }
      ctx.stroke();

      // 주 주파수 그리드
      ctx.font = "10px ui-monospace, SFMono-Regular, Consolas, monospace";
      for (const gf of MAJOR_FREQS) {
        if (gf < fmin || gf > fmax) continue;
        const x = Math.round(xOf(gf)) + 0.5;
        ctx.strokeStyle =
          gf === 1000 || gf === 3000 ? "rgba(255,255,255,0.09)" : "rgba(255,255,255,0.05)";
        ctx.beginPath();
        ctx.moveTo(x, padTop);
        ctx.lineTo(x, bottomY);
        ctx.stroke();

        ctx.fillStyle = "rgba(203, 213, 225, 0.45)";
        const txt = fmtHz(gf);
        const tw = ctx.measureText(txt).width;
        const tx = Math.min(w - tw - 3, Math.max(3, x - tw / 2));
        ctx.fillText(txt, tx, h - 5);
      }

      // 수평 dB 그리드
      for (const gd of GRID_DB) {
        const y = Math.round(yOf(gd)) + 0.5;
        ctx.strokeStyle =
          gd === -24 || gd === -48 ? "rgba(255,255,255,0.07)" : "rgba(255,255,255,0.038)";
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
        ctx.fillStyle = "rgba(148, 163, 184, 0.38)";
        ctx.fillText(`${gd}`, 5, y - 3);
      }

      // 📌 고정된 기준 포먼트 점선 (모음/성도 유지 연습용)
      if (showFormants && pinned && (pinned.f1 || pinned.f2)) {
        const pinItems: Array<[string, number | null]> = [
          ["🎯 F1", pinned.f1],
          ["🎯 F2", pinned.f2],
        ];
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = "rgba(251, 191, 36, 0.65)";
        ctx.lineWidth = 1.2;
        ctx.font = "10px ui-monospace, SFMono-Regular, Consolas, monospace";
        for (const [lbl, pf] of pinItems) {
          if (!pf || pf < fmin || pf > fmax) continue;
          const px = xOf(pf);
          ctx.beginPath();
          ctx.moveTo(px, padTop);
          ctx.lineTo(px, bottomY);
          ctx.stroke();

          ctx.fillStyle = "rgba(251, 191, 36, 0.88)";
          ctx.fillText(`${lbl} ${Math.round(pf)}`, px + 4, bottomY - 8);
        }
        ctx.restore();
      }

      const n = cur.freqs.length;
      if (n >= 2) {
        if (!smoothRef.current || smoothRef.current.length !== n) {
          smoothRef.current = new Float32Array(n).fill(FLOOR_DB);
        }
        if (!peakRef.current || peakRef.current.length !== n) {
          peakRef.current = new Float32Array(n).fill(FLOOR_DB);
        }
        const smooth = smoothRef.current;
        const peak = peakRef.current;

        for (let i = 0; i < n; i++) {
          const f = cur.freqs[i];
          const tiltOffset = tiltDbPerOct !== 0 ? tiltDbPerOct * Math.log2(f / 1000) : 0;
          const target = Math.max(FLOOR_DB, Math.min(TOP_DB, cur.db[i] + tiltOffset));

          if (!frozen) {
            if (target > smooth[i]) {
              smooth[i] = smooth[i] + (target - smooth[i]) * 0.58;
            } else {
              smooth[i] = Math.max(FLOOR_DB, smooth[i] * 0.86 + target * 0.14 - 0.25);
            }
            if (smooth[i] >= peak[i]) {
              peak[i] = smooth[i];
            } else {
              peak[i] = Math.max(FLOOR_DB, peak[i] - 0.08);
            }
          }
        }

        const xs = new Float32Array(n);
        const ys = new Float32Array(n);
        for (let i = 0; i < n; i++) {
          xs[i] = xOf(cur.freqs[i]);
          ys[i] = yOf(smooth[i]);
        }

        // 1) 피크 홀드 곡선
        if (showPeakHold) {
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(xs[0], yOf(peak[0]));
          for (let i = 1; i < n; i++) {
            const xc = (xs[i - 1] + xs[i]) * 0.5;
            const yc = (yOf(peak[i - 1]) + yOf(peak[i])) * 0.5;
            ctx.quadraticCurveTo(xs[i - 1], yOf(peak[i - 1]), xc, yc);
          }
          ctx.lineTo(xs[n - 1], yOf(peak[n - 1]));
          ctx.strokeStyle = "rgba(251, 191, 36, 0.38)";
          ctx.lineWidth = 1.05;
          ctx.stroke();
          ctx.restore();
        }

        // 2) 메인 연속 RTA 그라데이션 채우기
        const fillGrad = ctx.createLinearGradient(0, padTop, 0, bottomY);
        fillGrad.addColorStop(0, "rgba(45, 212, 191, 0.34)");
        fillGrad.addColorStop(0.45, "rgba(20, 184, 166, 0.14)");
        fillGrad.addColorStop(1, "rgba(13, 148, 136, 0.01)");

        ctx.beginPath();
        ctx.moveTo(xs[0], bottomY);
        ctx.lineTo(xs[0], ys[0]);
        for (let i = 1; i < n; i++) {
          const xc = (xs[i - 1] + xs[i]) * 0.5;
          const yc = (ys[i - 1] + ys[i]) * 0.5;
          ctx.quadraticCurveTo(xs[i - 1], ys[i - 1], xc, yc);
        }
        ctx.lineTo(xs[n - 1], ys[n - 1]);
        ctx.lineTo(xs[n - 1], bottomY);
        ctx.closePath();
        ctx.fillStyle = fillGrad;
        ctx.fill();

        // 3) 메인 연속 RTA 외곽선
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(xs[0], ys[0]);
        for (let i = 1; i < n; i++) {
          const xc = (xs[i - 1] + xs[i]) * 0.5;
          const yc = (ys[i - 1] + ys[i]) * 0.5;
          ctx.quadraticCurveTo(xs[i - 1], ys[i - 1], xc, yc);
        }
        ctx.lineTo(xs[n - 1], ys[n - 1]);
        ctx.shadowColor = "rgba(45, 212, 191, 0.42)";
        ctx.shadowBlur = 5;
        ctx.strokeStyle = "rgba(94, 234, 212, 0.95)";
        ctx.lineWidth = 1.6;
        ctx.lineJoin = "round";
        ctx.stroke();
        ctx.restore();

        // 4) 포먼트 찾기 레이어: LPC 성도 공명 포락선 + F1/F2/F3 마커 + 배음(H1~H4) 동조 도트
        if (showFormants) {
          const fm = cur.formant;
          const fs = fSmoothRef.current;

          // EMA 스무딩 + 짧은 잔상 유지 (~0.6초)로 발성 직후에도 포먼트 수치를 읽을 수 있게 함
          if (!frozen) {
            if (fm && (fm.f1 != null || fm.f2 != null || fm.f3 != null)) {
              const lerpF = (prev: number | null, next: number | null) =>
                next == null ? prev : prev == null ? next : prev + (next - prev) * 0.34;
              fs.f1 = lerpF(fs.f1, fm.f1);
              fs.f2 = lerpF(fs.f2, fm.f2);
              fs.f3 = lerpF(fs.f3, fm.f3);
              fs.hold = 38;
            } else if (fs.hold > 0) {
              fs.hold -= 1;
            } else {
              fs.f1 = fs.f2 = fs.f3 = null;
            }
          }

          // 4-A) 성도 공명 곡선 (LPC Spectral Envelope — 로즈 코랄 실선)
          if (fm && fm.env_freqs.length >= 4) {
            const en = fm.env_freqs.length;
            if (!envSmoothRef.current || envSmoothRef.current.length !== en) {
              envSmoothRef.current = new Float32Array(en).fill(FLOOR_DB);
            }
            const envSm = envSmoothRef.current;
            for (let i = 0; i < en; i++) {
              const ef = fm.env_freqs[i];
              const tiltOff = tiltDbPerOct !== 0 ? tiltDbPerOct * Math.log2(ef / 1000) : 0;
              const et = Math.max(FLOOR_DB, Math.min(TOP_DB, fm.env_db[i] + tiltOff));
              if (!frozen) {
                envSm[i] = envSm[i] < FLOOR_DB + 1 ? et : envSm[i] * 0.68 + et * 0.32;
              }
            }

            ctx.save();
            ctx.beginPath();
            const ex0 = xOf(fm.env_freqs[0]);
            const ey0 = yOf(envSm[0]);
            ctx.moveTo(ex0, ey0);
            for (let i = 1; i < en; i++) {
              const xp0 = xOf(fm.env_freqs[i - 1]);
              const yp0 = yOf(envSm[i - 1]);
              const xp1 = xOf(fm.env_freqs[i]);
              const yp1 = yOf(envSm[i]);
              ctx.quadraticCurveTo(xp0, yp0, (xp0 + xp1) * 0.5, (yp0 + yp1) * 0.5);
            }
            ctx.lineTo(xOf(fm.env_freqs[en - 1]), yOf(envSm[en - 1]));
            ctx.shadowColor = "rgba(244, 114, 182, 0.45)";
            ctx.shadowBlur = 6;
            ctx.strokeStyle = "rgba(244, 114, 182, 0.85)";
            ctx.lineWidth = 2.0;
            ctx.stroke();
            ctx.restore();
          }

          // 4-B) 유성 발성 시 배음(H1~H4) 포인트 표시 & 포먼트 동조 배음 강조
          if (fm && fm.voiced && fm.f0 && fm.f0 >= 65) {
            ctx.font = "9.5px ui-monospace, SFMono-Regular, Consolas, monospace";
            for (let hIdx = 1; hIdx <= 4; hIdx++) {
              const hf = fm.f0 * hIdx;
              if (hf < fmin || hf > fmax) continue;
              const hx = xOf(hf);
              // 곡선 위 가장 가까운 y 찾기
              let near = 0;
              let bd = Infinity;
              for (let i = 0; i < n; i++) {
                const d = Math.abs(xs[i] - hx);
                if (d < bd) {
                  bd = d;
                  near = i;
                }
              }
              const hy = ys[near];
              const isTuned = fm.tuning_harmonic === hIdx;

              ctx.beginPath();
              ctx.arc(hx, hy, isTuned ? 5 : 3, 0, Math.PI * 2);
              ctx.fillStyle = isTuned ? "rgba(251, 191, 36, 1)" : "rgba(186, 230, 253, 0.85)";
              ctx.fill();
              if (isTuned) {
                ctx.strokeStyle = "rgba(251, 191, 36, 0.45)";
                ctx.lineWidth = 4;
                ctx.stroke();
              }
              ctx.fillStyle = isTuned ? "rgba(251, 191, 36, 0.98)" : "rgba(186, 230, 253, 0.72)";
              ctx.fillText(`H${hIdx}`, hx - 6, Math.max(padTop + 12, hy - 8));
            }
          }

          // 4-C) F1 · F2 · F3 수직 기둥 & 음이름 필 배지 (겹침 자동 회피)
          const fList: Array<{ tag: string; hz: number | null; color: string; bg: string }> = [
            { tag: "F1", hz: fs.f1, color: "rgba(244, 114, 182, 0.96)", bg: "rgba(131, 24, 67, 0.82)" },
            { tag: "F2", hz: fs.f2, color: "rgba(192, 132, 252, 0.96)", bg: "rgba(88, 28, 135, 0.82)" },
            { tag: "F3", hz: fs.f3, color: "rgba(129, 140, 248, 0.92)", bg: "rgba(49, 46, 129, 0.80)" },
          ];

          const alphaMul = fs.hold > 0 && (!fm || fm.f1 == null) ? Math.min(1, fs.hold / 20) : 1;
          ctx.save();
          ctx.globalAlpha = alphaMul;
          ctx.font = "10.5px ui-monospace, SFMono-Regular, Consolas, monospace";

          let lastRightEdge = -999;
          let rowOffset = 0;

          for (const item of fList) {
            if (!item.hz || item.hz < fmin || item.hz > fmax) continue;
            const fx = xOf(item.hz);

            // 수직 공명 기둥
            const pillarGrad = ctx.createLinearGradient(0, padTop, 0, bottomY);
            pillarGrad.addColorStop(0, item.color);
            pillarGrad.addColorStop(1, "rgba(244, 114, 182, 0.05)");
            ctx.strokeStyle = pillarGrad;
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.moveTo(fx, padTop + 4);
            ctx.lineTo(fx, bottomY);
            ctx.stroke();

            // 상단 배지 텍스트: F1·F2는 보컬 브릿지 확인용 음이름까지 함께 표시
            const notePart = item.tag !== "F3" ? ` · ${freqToShortNote(item.hz, lang)}` : "";
            const txt = `${item.tag} ${fmtCompactHz(item.hz)}${notePart}`;
            const tw = ctx.measureText(txt).width + 12;
            const th = 19;
            let bx = Math.max(4, Math.min(w - tw - 4, fx - tw / 2));
            if (bx < lastRightEdge + 4) {
              rowOffset = (rowOffset + 1) % 2;
            } else {
              rowOffset = 0;
            }
            const by = padTop + 5 + rowOffset * 22;
            lastRightEdge = bx + tw;

            ctx.fillStyle = item.bg;
            ctx.strokeStyle = item.color;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.roundRect(bx, by, tw, th, 4);
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = "rgba(255, 255, 255, 0.96)";
            ctx.fillText(txt, bx + 6, by + 13);
          }
          ctx.restore();
        }

        // 5) 마우스 호버 크로스헤어
        const hv = hoverRef.current;
        if (hv && hv.x >= 0 && hv.x <= w && hv.y >= padTop && hv.y <= bottomY) {
          const hf = freqAtX(hv.x);
          let nearestIdx = 0;
          let bestDist = Infinity;
          for (let i = 0; i < n; i++) {
            const dist = Math.abs(xs[i] - hv.x);
            if (dist < bestDist) {
              bestDist = dist;
              nearestIdx = i;
            }
          }
          const curveY = ys[nearestIdx];
          const curveDb = smooth[nearestIdx];
          const cursorDb = dbAtY(hv.y);

          ctx.save();
          ctx.setLineDash([3, 3]);
          ctx.strokeStyle = "rgba(226, 232, 240, 0.28)";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(hv.x, padTop);
          ctx.lineTo(hv.x, bottomY);
          ctx.moveTo(0, hv.y);
          ctx.lineTo(w, hv.y);
          ctx.stroke();
          ctx.restore();

          ctx.beginPath();
          ctx.arc(xs[nearestIdx], curveY, 3.5, 0, Math.PI * 2);
          ctx.fillStyle = "rgba(94, 234, 212, 1)";
          ctx.fill();

          const noteTxt = freqToNoteLabel(hf, lang);
          const hzTxt = hf >= 1000 ? `${(hf / 1000).toFixed(2)} kHz` : `${Math.round(hf)} Hz`;
          const curLbl = lang === "ko" ? "커서" : "cur";
          const badge = `${hzTxt}  ·  ${noteTxt}  ·  ${curveDb.toFixed(1)} dB (${curLbl} ${cursorDb.toFixed(0)} dB)`;
          ctx.font = "11px ui-monospace, SFMono-Regular, Consolas, monospace";
          const bw = ctx.measureText(badge).width + 16;
          const bh = 22;
          const bx = Math.min(w - bw - 8, Math.max(8, hv.x + 10));
          const by = Math.max(padTop + 4, Math.min(bottomY - bh - 4, hv.y - bh - 8));

          ctx.fillStyle = "rgba(15, 23, 34, 0.92)";
          ctx.strokeStyle = "rgba(94, 234, 212, 0.45)";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.roundRect(bx, by, bw, bh, 5);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = "rgba(241, 245, 249, 0.95)";
          ctx.fillText(badge, bx + 8, by + 15);
        }
      }

      raf = requestAnimationFrame(render);
    };

    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, [lang, t, tiltDbPerOct, showPeakHold, showFormants, pinned, frozen]);

  const onMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    hoverRef.current = { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const onLeave = () => {
    hoverRef.current = null;
    forceHoverTick((x) => x + 1);
  };

  return (
    <div
      className="relative h-full w-full select-none cursor-crosshair"
      onMouseMove={onMove}
      onMouseLeave={onLeave}
    >
      <canvas ref={canvasRef} className="h-full w-full" />
      {freqs.length < 2 && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-muted-foreground/45">
          <Activity className="h-7 w-7" />
          <span className="text-xs">{t("spectrum.empty")}</span>
        </div>
      )}
    </div>
  );
}
