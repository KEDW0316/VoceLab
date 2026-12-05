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
  async save_take(label = "", favorite = false, scratchId = null) {
    const rec: SessionSummary = {
      id: `saved-${Date.now()}`,
      created_at: new Date().toISOString(),
      label: label.trim(),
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
      (s) => s.favorite || (keepLabeled && s.label.trim().length > 0)
    );
    return before - mockSessionsState.length;
  },
};

export const isBackendReady = () =>
  typeof window !== "undefined" && !!window.pywebview?.api;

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
    const onReady = () => finish(true);
    window.addEventListener("pywebviewready", onReady, { once: true });
    const start = Date.now();
    const poll = window.setInterval(() => {
      if (isBackendReady()) finish(true);
      else if (Date.now() - start > timeoutMs) finish(false);
    }, 100);
  });
  return _readyPromise;
}

export const api: PyApi = new Proxy({} as PyApi, {
  get(_t, prop: string) {
    const real = window.pywebview?.api as PyApi | undefined;
    const target = (real ?? mockApi) as unknown as Record<string, unknown>;
    return target[prop];
  },
});
