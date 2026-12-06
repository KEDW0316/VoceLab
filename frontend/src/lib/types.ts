export interface Device {
  index: number;
  label: string;
}

export interface Reference {
  title: string;
  citation: string;
  url: string;
  summary: string;
}

export interface Metric {
  key: string;
  label: string;
  value: number | null;
  display: string;
  unit: string;
  description: string;
  normal: string;
  category: string;
  status: "good" | "watch" | "poor" | "info";
  note: string;
  better: "high" | "low" | null;
  reference: Reference | null;
}

export interface AnalysisResult {
  duration: number;
  waveform: number[];
  peak_db?: number;
  metrics: Metric[];
  session_id?: string | null;
  scratch_id?: string | null;
}

export interface ScratchTake {
  id: string;
  num: number;
  created_at: string;
  duration: number;
  peak_db: number;
  saved_id: string | null;
}

export interface SessionSummary {
  id: string;
  created_at: string;
  label: string;
  memo?: string;
  favorite?: boolean;
  duration: number;
  cpps: number | null;
  cpps_status: Metric["status"];
}

export interface Scale {
  key: string;
  name: string;
  description: string;
  syllable: string;
  solfege: string;
  glide: boolean;
  max_offset?: number;
  min_offset?: number;
}

export interface MeterState {
  rms: number;
  peak: number;
  playing: boolean;
}

export interface VolumeState {
  playback: number;
  guide: number;
  auto_level: boolean;
}

export interface FormantFrame {
  f1: number | null;
  f2: number | null;
  f3: number | null;
  f0: number | null;
  voiced: boolean;
  tuning: string | null;
  tuning_harmonic: number | null;
  env_freqs: number[];
  env_db: number[];
}

export interface PitchState {
  hz: number | null;
  note?: string;
  octave?: number;
  cents?: number;
}

export interface LiveFrame {
  rms: number;
  peak: number;
  playing: boolean;
  freqs: number[];
  db: number[];
  pitch: PitchState;
  formant: FormantFrame | null;
}

export interface PyApi {
  list_devices(): Promise<{ inputs: Device[]; outputs: Device[] }>;
  set_output_device(index: number | null): Promise<void>;
  set_volume(playback: number, guide?: number | null, autoLevel?: boolean | null): Promise<VolumeState>;
  start_recording(inputIndex: number | null): Promise<void>;
  stop_recording(): Promise<AnalysisResult>;
  analyze_current(autosave?: boolean): Promise<AnalysisResult>;
  get_level(): Promise<number>;
  get_meter(): Promise<MeterState>;
  get_spectrum(): Promise<{ freqs: number[]; db: number[] }>;
  get_formants(maxFormant?: number): Promise<FormantFrame>;
  get_live_frame(includeFormants?: boolean, maxFormant?: number): Promise<LiveFrame>;
  get_pitch(): Promise<PitchState>;
  start_monitor(inputIndex: number | null): Promise<void>;
  stop_monitor(): Promise<void>;
  play(loop: boolean, start?: number, end?: number | null, speed?: number): Promise<void>;
  play_scratch(scratchId: string, loop: boolean, start?: number, end?: number | null, speed?: number): Promise<void>;
  play_session(id: string, loop: boolean, start?: number, end?: number | null, speed?: number): Promise<void>;
  stop_playback(): Promise<void>;
  list_scales(): Promise<Scale[]>;
  solfege_for(scaleKey: string, tonic: string): Promise<string>;
  play_guide_tone(scaleKey: string, tonic: string, tempo?: number): Promise<number>;
  play_scale_step(
    scaleKey: string,
    tonic: string,
    tempo?: number,
    cue?: boolean
  ): Promise<{ duration: number; cue_sec: number }>;
  build_scale_sequence(
    startTonic: string,
    endTonic: string,
    roundTrip?: boolean
  ): Promise<string[]>;
  list_scratch(): Promise<ScratchTake[]>;
  load_scratch(scratchId: string): Promise<AnalysisResult | null>;
  delete_scratch(scratchId: string): Promise<boolean>;
  save_take(
    label?: string,
    favorite?: boolean,
    scratchId?: string | null,
    memo?: string
  ): Promise<SessionSummary | null>;
  list_sessions(): Promise<SessionSummary[]>;
  get_session(id: string): Promise<AnalysisResult | null>;
  delete_session(id: string): Promise<boolean>;
  label_session(id: string, label: string): Promise<boolean>;
  update_session_meta(id: string, label: string, memo: string): Promise<SessionSummary | null>;
  toggle_favorite(id: string): Promise<SessionSummary | null>;
  clear_unstarred_sessions(keepLabeled?: boolean): Promise<number>;
  log_error(message: string): Promise<void>;
  open_logs_dir(): Promise<string>;
}
