import { createContext, useCallback, useContext, useState, type ReactNode } from "react";

export type Lang = "ko" | "en";

const STORAGE = "vocelab.lang";
const STORAGE_ONBOARDED = "vocelab.onboarded";

function readOnboarded(): boolean {
  try {
    return localStorage.getItem(STORAGE_ONBOARDED) === "1";
  } catch {
    return false;
  }
}

export function detectLang(): Lang {
  try {
    const saved = localStorage.getItem(STORAGE);
    if (saved === "ko" || saved === "en") return saved;
  } catch {
    /* ignore */
  }
  const nav = (typeof navigator !== "undefined" && navigator.language) || "en";
  return nav.toLowerCase().startsWith("ko") ? "ko" : "en";
}

const DICT: Record<string, { ko: string; en: string }> = {
  "donate": { ko: "후원", en: "Donate" },
  "donate.title": { ko: "개발자에게 커피 한 잔 ☕", en: "Buy the developer a coffee ☕" },
  "device.refresh": { ko: "장치 새로고침", en: "Refresh devices" },

  // Header / Settings
  "header.settings": { ko: "설정", en: "Settings" },
  "settings.title": { ko: "오디오 & 언어 설정", en: "Audio & Language Settings" },
  "settings.language": { ko: "언어", en: "Language" },
  "settings.input": { ko: "입력 장치 (마이크 / 인터페이스)", en: "Input (Mic / Audio Interface)" },
  "settings.output": { ko: "출력 장치 (헤드폰 / 스피커)", en: "Output (Headphones / Speaker)" },
  "settings.shortcuts": {
    ko: "단축키: Space 녹음/정지 · Enter 재생/정지 · L 반복 · [ / ] 스케일 반음 이동",
    en: "Shortcuts: Space Rec/Stop · Enter Play/Stop · L Loop · [ / ] Transpose scale",
  },
  "settings.openLogs": { ko: "로그 폴더 열기", en: "Open logs folder" },
  "settings.openLogs.title": {
    ko: "오류/크래시 로그가 기록되는 폴더(~/.vocelab/logs)를 엽니다.",
    en: "Open the crash & error log directory (~/.vocelab/logs).",
  },
  "settings.done": { ko: "완료", en: "Done" },

  // Welcome (first run)
  "welcome.greeting": { ko: "VoceLab에 오신 걸 환영해요", en: "Welcome to VoceLab" },
  "welcome.subtitle": {
    ko: "짧게 부르고, 멈추는 즉시 내 귀로 확인하며 발성 감각을 다듬어 보세요.",
    en: "Record a short phrase, hear it back immediately, and refine your voice by ear.",
  },
  "welcome.lang": { ko: "언어 / Language", en: "Language / 언어" },
  "welcome.device": { ko: "입력 장치 (마이크)", en: "Input device (microphone)" },
  "welcome.device.none": {
    ko: "장치를 찾는 중… 나중에 설정에서 선택할 수 있어요.",
    en: "Looking for devices… you can pick one later in Settings.",
  },
  "welcome.start": { ko: "시작하기", en: "Get started" },

  // Status bar
  "statusbar.noDevice": { ko: "장치 없음", en: "No device" },

  // Transport & Audio Mixer
  "transport.record": { ko: "녹음", en: "Record" },
  "transport.recording": { ko: "녹음 중…", en: "Recording…" },
  "transport.play": { ko: "재생", en: "Play" },
  "transport.stop": { ko: "정지", en: "Stop" },
  "transport.autoplay": { ko: "즉시 재생", en: "Auto-play" },
  "transport.autoplay.title": {
    ko: "켜면 녹음을 멈추는 순간 자동으로 재생해 바로 들어볼 수 있습니다.",
    en: "Automatically play the take the moment you stop recording.",
  },
  "transport.loop": { ko: "반복 재생", en: "Loop" },
  "transport.loop.title": {
    ko: "전체 또는 파형에서 드래그한 A–B 구간을 계속 반복 재생합니다. (L)",
    en: "Continuously loop the take or selected A–B waveform region. (L)",
  },
  "transport.record.start.title": { ko: "녹음 시작 (Space)", en: "Start recording (Space)" },
  "transport.record.stop.title": { ko: "녹음 정지 (Space)", en: "Stop recording (Space)" },
  "transport.play.title": { ko: "재생 / 정지 (Enter)", en: "Play / Stop (Enter)" },
  "transport.volume": { ko: "재생 볼륨", en: "Volume" },
  "transport.volume.reset": { ko: "더블클릭: 100%로 초기화", en: "Double-click to reset to 100%" },
  "transport.autolevel": { ko: "작은 소리 보정", en: "Auto-level" },
  "transport.autolevel.title": {
    ko: "작게 부른 발성(립트릴·가성 등)도 잘 들리도록 재생 음량을 자동 보정합니다.",
    en: "Automatically boost quiet takes (lip trills, falsetto) to a comfortable listening level.",
  },
  "transport.speed": { ko: "재생 속도", en: "Speed" },
  "transport.speed.title": {
    ko: "음정(피치)은 그대로 유지한 채 재생 속도만 늦춰 세밀하게 들어봅니다.",
    en: "Slow down playback while keeping exact vocal pitch.",
  },
  "meter.clip": { ko: "피크 주의", en: "CLIP" },

  // Panels
  "panel.waveform": { ko: "현재 테이크 & 파형", en: "Current Take & Waveform" },
  "panel.spectrum": { ko: "스펙트럼 분석기 (RTA)", en: "Spectrum Analyzer (RTA)" },
  "panel.pitch": { ko: "실시간 음정", en: "Live Pitch" },
  "panel.library": { ko: "테이크 & 보관함", en: "Takes & Library" },
  "panel.scales": { ko: "스케일 연습", en: "Scale Practice" },

  // Pro Spectrum & Formant Finder
  "spectrum.freeze": { ko: "프리즈", en: "Freeze" },
  "spectrum.resume": { ko: "재개", en: "Live" },
  "spectrum.frozen": { ko: "프리즈됨", en: "Frozen" },
  "spectrum.freeze.title": { ko: "현재 스펙트럼과 포먼트를 멈춰서 자세히 확인", en: "Freeze current RTA & formant curve" },
  "spectrum.peakHold": { ko: "피크 홀드", en: "Peak" },
  "spectrum.peakHold.title": { ko: "배음·포먼트 최고치 잔상 표시 토글", en: "Toggle peak-hold trace" },
  "spectrum.peakReset": { ko: "피크 초기화", en: "Reset peaks" },
  "spectrum.tilt.title": {
    ko: "스펙트럼 기울기 보정 (보컬 고역 배음·링 대역을 보기 쉽게 보정, 업계 표준 +3/+4.5 dB/oct)",
    en: "Spectral tilt (industry-standard +3/+4.5 dB/oct slope for clear high-frequency harmonics)",
  },
  "spectrum.formant": { ko: "포먼트", en: "Formants" },
  "spectrum.formant.title": {
    ko: "성도 공명 곡선(LPC)과 F1·F2·F3 위치, 배음 동조(Formant Tuning)를 실시간으로 찾습니다. 속삭임('하/호/히')으로 성도 스캔도 가능!",
    en: "Track vocal-tract LPC curve, F1–F3 positions, and harmonic-formant tuning. Also works on whispered vowels!",
  },
  "spectrum.tract.male": { ko: "남성 성도", en: "Male tract" },
  "spectrum.tract.female": { ko: "여성 성도", en: "Female tract" },
  "spectrum.tract.title": {
    ko: "성도 길이 기준 포먼트 탐색 상한 전환 (남성 5.0 kHz / 여성 5.5 kHz)",
    en: "Switch vocal-tract ceiling for accurate F1–F3 separation (5.0 kHz / 5.5 kHz)",
  },
  "spectrum.pin": { ko: "포먼트 고정", en: "Pin F1/F2" },
  "spectrum.unpin": { ko: "고정 해제", en: "Unpin" },
  "spectrum.pin.title": {
    ko: "현재 감지된 F1·F2 위치를 기준 점선으로 고정해 스케일/고음 발성 중 모음 공명 유지 여부를 비교합니다.",
    en: "Pin current F1 & F2 as target lines to check vowel/resonance stability while singing.",
  },
  "spectrum.whisper": { ko: "속삭임 스캔", en: "Whisper scan" },
  "spectrum.tuning": { ko: "{pair} 동조", en: "{pair} tuned" },
  "spectrum.zone.low": { ko: "기본음(저역)", en: "Fundamental" },
  "spectrum.zone.vowel": { ko: "모음·두께", en: "Vowel / Body" },
  "spectrum.zone.ring": { ko: "성악 링·선명도", en: "Ring / Presence" },
  "spectrum.zone.air": { ko: "공기감·배음", en: "Air" },
  "spectrum.empty": {
    ko: "마이크 입력 또는 재생 신호를 기다리는 중…",
    en: "Waiting for mic input or playback signal…",
  },

  // Waveform & Quick Save
  "waveform.empty": {
    ko: "Space 키나 빨간 버튼으로 짧게 부르고 바로 들어보세요",
    en: "Press Space or Record to sing a phrase and hear it right back",
  },
  "waveform.seek.title": {
    ko: "클릭: 해당 위치부터 재생 · 드래그: A–B 구간 반복 선택",
    en: "Click to seek · Drag to select an A–B loop region",
  },
  "waveform.clearRegion": { ko: "구간 해제", en: "Clear A–B" },
  "waveform.scratchBadge": { ko: "임시 #{n}", en: "Scratch #{n}" },
  "waveform.namePlaceholder": { ko: "이름 (예: 믹스 G4)", en: "Title (e.g. Mix G4)" },
  "waveform.memoPlaceholder": { ko: "간단 메모 (예: 턱 힘 빼고 어/오 발음)", en: "Quick memo (e.g. jaw relaxed, uh/oh vowel)" },
  "waveform.save": { ko: "보관", en: "Save" },
  "waveform.saveFav": { ko: "★ 즐겨찾기로 보관", en: "★ Save as Favorite" },
  "waveform.saved": { ko: "보관됨", en: "Saved" },
  "waveform.editMeta": { ko: "이름·메모 수정", en: "Edit title & memo" },

  // Pitch
  "pitch.empty": { ko: "소리를 내거나 재생하면 음정이 표시됩니다", en: "Sing or play back to see live pitch" },
  "pitch.cents": { ko: "센트", en: "¢" },
  "pitch.inTune": { ko: "정확", en: "In tune" },

  // Scale practice (Continuous Range Workout)
  "scales.guide": { ko: "첫 음 듣기", en: "Preview" },
  "scales.guide.title": { ko: "시작 키에서 스케일 1회 미리듣기", en: "Play the scale once on the start key" },
  "scales.startRun": { ko: "연속 시작", en: "Start Workout" },
  "scales.pause": { ko: "일시정지", en: "Pause" },
  "scales.resume": { ko: "이어하기", en: "Resume" },
  "scales.stopRun": { ko: "정지", en: "Stop" },
  "scales.prevStep": { ko: "이전 음 ([)", en: "Previous key ([)" },
  "scales.nextStep": { ko: "다음 음 (])", en: "Next key (])" },
  "scales.guideVol": { ko: "가이드 볼륨", en: "Guide vol" },
  "scales.syllable": { ko: "발음", en: "Syllable" },
  "scales.glide": { ko: "글라이드 ↗↘", en: "Glide ↗↘" },
  "scales.range": { ko: "진행 범위", en: "Range" },
  "scales.roundTrip": { ko: "↑↓ 왕복", en: "↑↓ Up & Down" },
  "scales.oneWay": { ko: "→ 편도", en: "→ One-way" },
  "scales.roundTrip.title": {
    ko: "시작음에서 끝음까지 반음씩 올라간 뒤 다시 시작음까지 내려옵니다.",
    en: "Ascend by semitones from Start to End, then descend back to Start.",
  },
  "scales.peakNote": { ko: "최고 발성음", en: "Peak note" },
  "scales.stepsCount": { ko: "{n}회", en: "{n} steps" },
  "scales.tempo": { ko: "템포", en: "Tempo" },
  "scales.rest": { ko: "숨 고르기", en: "Breath" },
  "scales.cue": { ko: "예비 화음", en: "Chord cue" },
  "scales.cue.title": {
    ko: "켜면 다음 반음으로 넘어갈 때 피아노가 새 키의 으뜸화음과 첫 음을 먼저 짚어줍니다.",
    en: "Plays the new key's chord & starting pitch before each scale.",
  },
  "scales.preset.mMid": { ko: "남성 기본", en: "Male Mid" },
  "scales.preset.mBridge": { ko: "남성 브릿지", en: "Male Bridge" },
  "scales.preset.fMid": { ko: "여성 기본", en: "Female Mid" },
  "scales.preset.fHigh": { ko: "여성 고음", en: "Female High" },
  "scales.dirUp": { ko: "↑ 상행", en: "↑ Up" },
  "scales.dirDown": { ko: "↓ 하행", en: "↓ Down" },
  "scales.topShort": { ko: "최고", en: "top" },

  // Takes & Library
  "library.scratchTitle": { ko: "방금 부른 임시 테이크 (비교 듣기)", en: "Recent Scratch Takes (Quick Compare)" },
  "library.scratchHint": { ko: "자동 저장 안 됨", en: "Not saved to disk" },
  "library.scratchEmpty": {
    ko: "연습 녹음은 디스크를 어지럽히지 않고 여기에 최근 6개만 임시 유지됩니다.",
    en: "Practice takes stay here in memory (up to 6) without cluttering your disk.",
  },
  "library.latest": { ko: "방금", en: "Latest" },
  "library.prev": { ko: "직전", en: "Prev" },
  "library.savedTitle": { ko: "보관함", en: "Saved Library" },
  "library.tabAll": { ko: "전체", en: "All" },
  "library.tabFav": { ko: "★ 즐겨찾기", en: "★ Favorites" },
  "library.cleanUntitled": { ko: "무제 정리", en: "Clean untitled" },
  "library.cleanConfirm": { ko: "정말 지울까요?", en: "Confirm?" },
  "library.cleanTitle": {
    ko: "즐겨찾기(★)나 이름이 없는 예전 '무제' 기록만 한 번에 정리합니다.",
    en: "Remove all unstarred 'Untitled' takes while keeping ★ favorites and named takes.",
  },
  "library.emptyAll": {
    ko: "보관된 테이크가 없습니다. 마음에 드는 발성이 나왔을 때 [보관 저장]이나 ★ 버튼을 눌러 남겨두세요.",
    en: "No saved takes yet. Click [Save] or ★ on a take worth keeping.",
  },
  "library.emptyFav": {
    ko: "★ 별표한 즐겨찾기 테이크가 아직 없습니다.",
    en: "No ★ favorited takes yet.",
  },
  "library.untitled": { ko: "이름 없는 테이크 (클릭해 이름·메모 입력)", en: "Untitled take (click to add title & memo)" },
  "library.renamePlaceholder": { ko: "테이크 이름", en: "Take title" },
  "library.memoPlaceholder": { ko: "발성 느낌·피드백 메모 (Enter 저장, Shift+Enter 줄바꿈)", en: "Practice memo (Enter to save, Shift+Enter newline)" },
  "library.addMemo": { ko: "+ 메모", en: "+ Memo" },
  "library.saveEdit": { ko: "저장", en: "Save" },
  "library.cancelEdit": { ko: "취소", en: "Cancel" },
  "library.rename": { ko: "이름·메모 수정", en: "Edit title & memo" },
  "library.favToggle": { ko: "즐겨찾기 토글", en: "Toggle favorite" },
  "library.play": { ko: "재생", en: "Play" },
  "library.delete": { ko: "삭제", en: "Delete" },

  // Status line
  "st.idle": {
    ko: "준비됨 — Space 키로 짧게 녹음하고 바로 들어보세요.",
    en: "Ready — press Space to record a short phrase and hear it back.",
  },
  "st.ready": {
    ko: "준비됨 — Space 녹음/정지 · Enter 재생 · 파형 드래그로 구간 반복",
    en: "Ready — Space Rec/Stop · Enter Play · Drag waveform for A–B loop",
  },
  "st.recording": { ko: "● 녹음 중… 발성 후 Space를 누르면 바로 재생됩니다.", en: "● Recording… press Space when done to hear it back." },
  "st.recordedPlay": {
    ko: "녹음 완료 ({s}s) — 재생 중 · 다시 부르려면 바로 Space",
    en: "Recorded ({s}s) — playing back · press Space anytime for next rep",
  },
  "st.recordedIdle": {
    ko: "녹음 완료 ({s}s) — Enter 또는 파형 클릭으로 재생하세요.",
    en: "Recorded ({s}s) — press Enter or click the waveform to play.",
  },
  "st.saved": { ko: "보관함에 저장했습니다.", en: "Saved to library." },
  "st.cleaned": { ko: "이름 없는 무제 기록 {n}개를 정리했습니다.", en: "Cleaned up {n} untitled takes." },
  "st.demo": {
    ko: "데모 모드 — 목 데이터로 동작 중",
    en: "Demo mode — running on mock data",
  },
  "st.seed": { ko: "녹음 완료 ({s}s)", en: "Recorded ({s}s)" },
  "st.loaded": {
    ko: "테이크 불러옴 — Enter 또는 파형 클릭으로 들어보세요.",
    en: "Take loaded — press Enter or click the waveform to listen.",
  },
};

interface Ctx {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
  onboarded: boolean;
  completeOnboarding: () => void;
}

const I18nContext = createContext<Ctx>({
  lang: "ko",
  setLang: () => {},
  t: (k) => k,
  onboarded: true,
  completeOnboarding: () => {},
});

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(detectLang);
  const [onboarded, setOnboarded] = useState<boolean>(readOnboarded);
  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    try {
      localStorage.setItem(STORAGE, l);
    } catch {
      /* ignore */
    }
  }, []);
  const completeOnboarding = useCallback(() => {
    setOnboarded(true);
    try {
      localStorage.setItem(STORAGE_ONBOARDED, "1");
    } catch {
      /* ignore */
    }
  }, []);
  const t = useCallback(
    (key: string, vars?: Record<string, string | number>) => {
      let s = DICT[key]?.[lang] ?? key;
      if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, String(v));
      return s;
    },
    [lang]
  );
  return (
    <I18nContext.Provider value={{ lang, setLang, t, onboarded, completeOnboarding }}>
      {children}
    </I18nContext.Provider>
  );
}

export const useI18n = () => useContext(I18nContext);
