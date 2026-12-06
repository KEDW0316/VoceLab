import type { PyApi, ScratchTake, SessionSummary } from "./types";
import * as mock from "./mock";

declare global {
  interface Window {
    pywebview?: { api: PyApi };
  }
}

let mockSessionsState: SessionSummary[] = [...mock.mockSessions];
let mockScratchState: ScratchTake[] = [...mock.mockScratchTakes];
let mockSeq = 2;
let mockVol = { playback: 1.0, guide: 0.45, auto_level: false };

const mockApi: PyApi = {
  async list_devices() {
    return { inputs: mock.mockInputs, outputs: mock.mockOutputs };
  },
  async set_output_device() {},
  async set_volume(playback, guide, autoLevel) {
    mockVol = {
      playback,
      guide: guide ?? mockVol.guide,
      auto_level: autoLevel ?? mockVol.auto_level,
    };
    return mockVol;
  },
  async start_recording() {},
  async stop_recording() {
    mockSeq += 1;
    const id = `scratch-${mockSeq}`;
    const entry: ScratchTake = {
      id,
      num: mockSeq,
      created_at: new Date().toTimeString().slice(0, 8),
      duration: 2.2,
      peak_db: -7.2,
      saved_id: null,
    };
    mockScratchState = [entry, ...mockScratchState].slice(0, 6);
    return {
      duration: entry.duration,
      waveform: mock.mockWaveform(),
      peak_db: entry.peak_db,
      metrics: [],
      session_id: null,
      scratch_id: id,
    };
  },
  async analyze_current() {
    return mock.mockAnalysis;
  },
  async get_level() {
    return 0.12 + Math.random() * 0.15;
  },
  async get_meter() {
    const rms = 0.1 + Math.random() * 0.12;
    return { rms, peak: Math.min(0.95, rms * 1.9), playing: false };
  },
  async get_spectrum() {
    return mock.mockSpectrum();
  },
  async get_formants() {
    return mock.mockFormants();
  },
  async get_live_frame(includeFormants = true) {
    const sp = mock.mockSpectrum();
    const rms = 0.1 + Math.random() * 0.12;
    return {
      rms,
      peak: Math.min(0.95, rms * 1.9),
      playing: false,
      freqs: sp.freqs,
      db: sp.db,
      pitch: { hz: 220.5, note: "A", octave: 3, cents: 4 },
      formant: includeFormants ? mock.mockFormants() : null,
    };
  },
  async get_pitch() {
    return { hz: 220.5, note: "A", octave: 3, cents: 4 };
  },
  async start_monitor() {},
  async stop_monitor() {},
  async play() {},
  async play_scratch() {},
  async play_session() {},
  async stop_playback() {},
  async list_scales() {
    return mock.mockScales;
  },
  async solfege_for(scaleKey) {
    return mock.mockScales.find((s) => s.key === scaleKey)?.solfege ?? "";
  },
  async play_guide_tone(_scaleKey, _tonic, tempo = 1) {
    return 2.6 / tempo;
  },
  async play_scale_step(_scaleKey, _tonic, tempo = 1, cue = true) {
    const cueSec = cue ? 0.55 / Math.sqrt(tempo) : 0;
    return { duration: cueSec + 2.8 / tempo, cue_sec: cueSec };
  },
  async build_scale_sequence(startTonic, endTonic, roundTrip = true) {
    const notes = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
    const toMidi = (s: string) => {
      const m = s.match(/^([A-G]#?)(-?\d+)$/);
      if (!m) return 60;
      return (Number(m[2]) + 1) * 12 + notes.indexOf(m[1]);
    };
    const fromMidi = (midi: number) => `${notes[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;
    const m0 = toMidi(startTonic);
    const m1 = toMidi(endTonic);
    if (m0 === m1) return [fromMidi(m0)];
    const step = m1 > m0 ? 1 : -1;
    const fwd: string[] = [];
    for (let m = m0; step > 0 ? m <= m1 : m >= m1; m += step) fwd.push(fromMidi(m));
    return roundTrip && fwd.length > 1 ? [...fwd, ...fwd.slice(0, -1).reverse()] : fwd;
  },
  async list_scratch() {
    return mockScratchState;
  },
  async load_scratch(scratchId) {
    const item = mockScratchState.find((x) => x.id === scratchId);
    if (!item) return null;
    return {
      duration: item.duration,
      waveform: mock.mockWaveform(),
      peak_db: item.peak_db,
      metrics: [],
      session_id: item.saved_id,
      scratch_id: item.id,
    };
  },
  async delete_scratch(scratchId) {
    mockScratchState = mockScratchState.filter((x) => x.id !== scratchId);
    return true;
  },
  async save_take(label = "", favorite = false, scratchId = null, memo = "") {
    const rec: SessionSummary = {
      id: `saved-${Date.now()}`,
      created_at: new Date().toISOString(),
      label: label.trim(),
      memo: memo.trim(),
      favorite,
      duration: 2.2,
      cpps: null,
      cpps_status: "info",
    };
    mockSessionsState = [rec, ...mockSessionsState];
    if (scratchId) {
      mockScratchState = mockScratchState.map((x) =>
        x.id === scratchId ? { ...x, saved_id: rec.id } : x
      );
    }
    return rec;
  },
  async list_sessions() {
    return mockSessionsState;
  },
  async get_session(id) {
    const found = mockSessionsState.find((s) => s.id === id);
    if (!found) return null;
    return {
      duration: found.duration,
      waveform: mock.mockWaveform(),
      peak_db: -7.5,
      metrics: [],
      session_id: id,
    };
  },
  async delete_session(id) {
    mockSessionsState = mockSessionsState.filter((s) => s.id !== id);
    return true;
  },
  async label_session(id, label) {
    mockSessionsState = mockSessionsState.map((s) =>
      s.id === id ? { ...s, label: label.trim() } : s
    );
    return true;
  },
  async update_session_meta(id, label, memo) {
    let updated: SessionSummary | null = null;
    mockSessionsState = mockSessionsState.map((s) => {
      if (s.id !== id) return s;
      updated = { ...s, label: label.trim(), memo: memo.trim() };
      return updated;
    });
    return updated;
  },
  async toggle_favorite(id) {
    let updated: SessionSummary | null = null;
    mockSessionsState = mockSessionsState.map((s) => {
      if (s.id !== id) return s;
      updated = { ...s, favorite: !s.favorite };
      return updated;
    });
    return updated;
  },
  async clear_unstarred_sessions(keepLabeled = true) {
    const before = mockSessionsState.length;
    mockSessionsState = mockSessionsState.filter(
      (s) => s.favorite || (keepLabeled && (s.label.trim().length > 0 || (s.memo ?? "").trim().length > 0))
    );
    return before - mockSessionsState.length;
  },
  async log_error() {},
  async open_logs_dir() {
    return "~/.vocelab/logs";
  },
};

// pywebview 6.x는 초기 로드 시 빈 객체 window.pywebview.api = {} 를 먼저 주입한 뒤
// 'pywebviewready' 시점에 실제 메서드들을 채운다. 따라서 메서드 함수 존재 여부로 판별한다.
export const isBackendReady = () =>
  typeof window !== "undefined" &&
  typeof (window.pywebview?.api as Partial<PyApi> | undefined)?.list_devices === "function";

let _readyPromise: Promise<boolean> | null = null;
export function whenBackendReady(timeoutMs = 2000): Promise<boolean> {
  if (_readyPromise) return _readyPromise;
  _readyPromise = new Promise<boolean>((resolve) => {
    if (isBackendReady()) return resolve(true);
    let done = false;
    const finish = (v: boolean) => {
      if (done) return;
      done = true;
      window.clearInterval(poll);
      window.removeEventListener("pywebviewready", onReady);
      resolve(v);
    };
    const onReady = () => {
      if (isBackendReady()) finish(true);
    };
    window.addEventListener("pywebviewready", onReady);
    const start = Date.now();
    const poll = window.setInterval(() => {
      if (isBackendReady()) finish(true);
      else if (Date.now() - start > timeoutMs) finish(false);
    }, 50);
  });
  return _readyPromise;
}

export const api: PyApi = new Proxy({} as PyApi, {
  get(_t, prop: string | symbol) {
    if (typeof prop !== "string" || prop === "then") return undefined;
    return async (...args: unknown[]) => {
      const getRealFn = () => {
        const apiObj = window.pywebview?.api as unknown as Record<string, unknown> | undefined;
        const fn = apiObj?.[prop];
        return typeof fn === "function" ? fn.bind(apiObj) : null;
      };

      let realFn = getRealFn();
      if (!realFn && typeof window !== "undefined" && "pywebview" in window) {
        // pywebview 호스트 안이지만 아직 'pywebviewready' 전인 짧은 구간 → 준비 완료까지 대기
        await whenBackendReady();
        realFn = getRealFn();
      }
      if (realFn) {
        return realFn(...args);
      }

      const fallback = (mockApi as unknown as Record<string, unknown>)[prop];
      if (typeof fallback === "function") {
        return (fallback as (...a: unknown[]) => unknown)(...args);
      }
      return undefined;
    };
  },
});
