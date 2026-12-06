import type { AnalysisResult, Device, FormantFrame, Metric, Scale, ScratchTake, SessionSummary } from "./types";

const BETTER: Record<string, "high" | "low" | null> = {
  cpps: "high", hnr: "high", jitter: "low", shimmer: "low",
};

export const mockInputs: Device[] = [
  { index: 0, label: "Focusrite Scarlett 2i2 [WASAPI]" },
  { index: 1, label: "내장 마이크 [WASAPI]" },
];
export const mockOutputs: Device[] = [
  { index: 2, label: "Focusrite USB Audio Out [WASAPI]" },
  { index: 3, label: "Headphones [WASAPI]" },
];

export const mockScales: Scale[] = [
  { key: "five_tone", name: "5-tone 스케일", syllable: "마/아 (ma)", glide: false, max_offset: 7, min_offset: 0, solfege: "도 레 미 파 솔 파 미 레 도", description: "도레미파솔파미레도. 가장 기본적인 음정 워밍업. 반음씩 올려가며 반복." },
  { key: "major_octave", name: "메이저 스케일 (옥타브)", syllable: "아 (ah)", glide: false, max_offset: 12, min_offset: 0, solfege: "도 레 미 파 솔 라 시 도˙ …", description: "한 옥타브 전체를 오르내린다." },
  { key: "major_triad", name: "아르페지오 (3화음)", syllable: "마/모 (mo)", glide: false, max_offset: 12, min_offset: 0, solfege: "도 미 솔 도˙ 솔 미 도", description: "화음 음정 감각과 음역 확장에 좋다." },
  { key: "staccato_arp", name: "스타카토 아르페지오", syllable: "하/헤 (he)", glide: false, max_offset: 7, min_offset: 0, solfege: "도 미 솔 미 도", description: "짧게 끊어서. 성대 민첩성·온셋 훈련." },
  { key: "sustained_vowel", name: "지속 모음 (롱톤)", syllable: "아 (ah)", glide: false, max_offset: 0, min_offset: 0, solfege: "도", description: "한 음을 길게 내며 호흡 지지와 공명 밸런스를 확인." },
  { key: "siren", name: "사이렌 (글라이드)", syllable: "응 (ng)", glide: true, max_offset: 12, min_offset: 0, solfege: "글라이드 ↗↘", description: "끊지 않고 한 옥타브 오르내리며 성구를 자연스럽게 연결." },
];

function mk(
  key: string, label: string, value: number | null, unit: string,
  category: string, description: string, normal = "",
  status: Metric["status"] = "info", note = "",
): Metric {
  return {
    key, label, value, unit, category, description, normal, status, note,
    better: BETTER[key] ?? null,
    display: value === null ? "—" : value.toFixed(2),
    reference: { title: `${label} 출처`, citation: "", url: "https://doi.org/10.0000/example", summary: description },
  };
}

export const mockScratchTakes: ScratchTake[] = [
  { id: "scratch-2", num: 2, created_at: "15:52:18", duration: 2.3, peak_db: -6.4, saved_id: null },
  { id: "scratch-1", num: 1, created_at: "15:51:42", duration: 2.1, peak_db: -9.8, saved_id: null },
];

export const mockSessions: SessionSummary[] = [
  { id: "20261204-1540-aa", created_at: "2026-12-04T15:40:00", label: "믹스보이스 G4 감각 좋았던 테이크", memo: "턱 힘 빼고 어/오 사이 모음 유지할 때 F1≈H2 잘 붙음", favorite: true, duration: 2.4, cpps: 8.91, cpps_status: "good" },
  { id: "20261204-1520-bb", created_at: "2026-12-04T15:20:00", label: "5-tone 연구개 열림 체크", memo: "상행 마지막 음에서 호흡 압력 과하지 않게 주의", favorite: false, duration: 1.9, cpps: 7.4, cpps_status: "good" },
];

export const mockMetrics: Metric[] = [
  mk("cpps", "CPPS", 8.91, "dB", "음질", "켑스트럼 피크 두드러짐.", "≥ 4 dB 권장", "good", "또렷하고 안정적인 발성"),
  mk("hnr", "HNR", 23.4, "dB", "음질", "배음 대비 잡음 비.", "≥ 20 dB", "good", "깨끗한 발성"),
  mk("jitter", "Jitter", 0.82, "%", "음질", "주기 간 주파수 섭동.", "< 1%", "good", "안정적"),
  mk("shimmer", "Shimmer", 2.95, "%", "음질", "주기 간 진폭 섭동.", "< 3.8%", "good", "음량 안정적"),
];

export function mockWaveform(n = 600): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const t = i / n;
    const env = Math.pow(Math.sin(Math.PI * t), 0.75);
    const phrase = 0.58 + 0.35 * Math.sin(2 * Math.PI * 3.2 * t) + 0.12 * Math.sin(2 * Math.PI * 19 * t);
    out.push(Math.max(0.03, Math.min(1, env * phrase)));
  }
  return out;
}

// 실제 보컬 배음(H1~H24) + 포먼트 엔벨로프(F1/F2/F3/Singer's Formant)를 모사하는 프로 RTA 목 스펙트럼
export function mockSpectrum(n = 360): { freqs: number[]; db: number[] } {
  const fmin = 50, fmax = 16000;
  const f0 = 220 * (1 + 0.008 * Math.sin(Date.now() / 220)); // A3 + 자연스러운 비브라토
  const formants = [
    [680, 12, 160],
    [1180, 9, 240],
    [2950, 11, 380], // Singer's formant ring
    [4200, 4, 600],
  ];
  const freqs: number[] = [];
  const db: number[] = [];

  for (let i = 0; i < n; i++) {
    const f = fmin * Math.pow(fmax / fmin, i / (n - 1));
    // 기본 노이즈 플로어
    let val = -84 - 3 * Math.log2(Math.max(1, f / 200)) + (Math.random() - 0.5) * 2.2;

    // 포먼트 공명 엔벨로프
    let env = -22 - 5.5 * Math.log2(Math.max(0.5, f / f0));
    for (const [fc, gain, bw] of formants) {
      const d = (f - fc) / bw;
      env += gain * Math.exp(-0.5 * d * d);
    }

    // 배음 빗(Harmonic comb: k * f0) + 고역 자연스러운 호흡/공기감 롤오프
    const k = Math.max(1, Math.round(f / f0));
    if (k <= 60) {
      const df = Math.abs(f - k * f0);
      const width = Math.max(6, f * 0.022);
      const harm = env - 15 * Math.pow(df / width, 2);
      val = Math.max(val, harm + (Math.random() - 0.5) * 1.2);
    }
    if (f > 5000) {
      const air = -56 - 9 * Math.log2(f / 5000) + (Math.random() - 0.5) * 2.5;
      val = Math.max(val, air);
    }

    freqs.push(Math.round(f * 10) / 10);
    db.push(Math.max(-96, Math.min(0, Math.round(val * 10) / 10)));
  }
  return { freqs, db };
}

export function mockFormants(): FormantFrame {
  const fmin = 80, fmax = 5000, n = 120;
  const f0 = 220;
  const formants = [
    [680, 12, 160],
    [1180, 9, 240],
    [2950, 11, 380],
    [4200, 4, 600],
  ];
  const env_freqs: number[] = [];
  const env_db: number[] = [];
  for (let i = 0; i < n; i++) {
    const f = fmin * Math.pow(fmax / fmin, i / (n - 1));
    let env = -22 - 5.5 * Math.log2(Math.max(0.5, f / f0));
    for (const [fc, gain, bw] of formants) {
      const d = (f - fc) / bw;
      env += gain * Math.exp(-0.5 * d * d);
    }
    env_freqs.push(Math.round(f * 10) / 10);
    env_db.push(Math.round(env * 10) / 10);
  }
  return {
    f1: 682,
    f2: 1184,
    f3: 2945,
    f0: 220,
    voiced: true,
    tuning: "F1≈H3",
    tuning_harmonic: 3,
    env_freqs,
    env_db,
  };
}

export const mockAnalysis: AnalysisResult = {
  duration: 2.3,
  waveform: mockWaveform(),
  peak_db: -6.4,
  metrics: mockMetrics,
  scratch_id: "scratch-2",
};

export const mockAnalysisBefore: AnalysisResult = {
  duration: 1.9,
  waveform: mockWaveform(),
  peak_db: -9.8,
  metrics: mockMetrics,
};
