"""가이드 톤 및 연속 스케일 워크아웃 합성 (순수 numpy, UI/하드웨어 비의존).

스케일 연습용 단음·예비 화음(코치 큐)·연속 반음 진행 시퀀스를 생성한다.
"""

from __future__ import annotations

import numpy as np

A4_MIDI = 69
A4_HZ = 440.0

_NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]

_SOLFEGE = {
    0: "도", 1: "도#", 2: "레", 3: "미♭", 4: "미", 5: "파",
    6: "파#", 7: "솔", 8: "솔#", 9: "라", 10: "시♭", 11: "시",
}


def note_name_to_midi(name: str) -> int:
    """'C4', 'A#3' 같은 음이름을 MIDI 번호로 변환 (C4 = 60)."""
    name = name.strip().upper()
    i = len(name)
    while i > 0 and (name[i - 1].isdigit() or name[i - 1] == "-"):
        i -= 1
    pitch, octave = name[:i], int(name[i:])
    if pitch not in _NOTE_NAMES:
        raise ValueError(f"알 수 없는 음이름: {name}")
    return (octave + 1) * 12 + _NOTE_NAMES.index(pitch)


def midi_to_note_name(midi: int) -> str:
    """MIDI 번호를 'C4' 형식 음이름으로 변환."""
    m = int(round(midi))
    name = _NOTE_NAMES[m % 12]
    octave = m // 12 - 1
    return f"{name}{octave}"


def midi_to_freq(midi: float) -> float:
    return A4_HZ * 2.0 ** ((midi - A4_MIDI) / 12.0)


def note_name_to_freq(name: str) -> float:
    return midi_to_freq(note_name_to_midi(name))


def freq_to_note(hz: float) -> tuple[str, int, int]:
    """주파수(Hz)를 (음이름, 옥타브, 센트편차)로 변환. 예: 442 → ('A', 4, +8)."""
    midi = 69.0 + 12.0 * np.log2(hz / A4_HZ)
    nearest = int(round(midi))
    name = _NOTE_NAMES[nearest % 12]
    octave = nearest // 12 - 1
    cents = int(round((midi - nearest) * 100))
    return name, octave, cents


def build_tonic_sequence(
    start_tonic: str, end_tonic: str, round_trip: bool = True
) -> list[str]:
    """시작음~끝음 반음 진행 목록 생성. round_trip=True면 끝음 찍고 다시 시작음까지 하행."""
    m0 = note_name_to_midi(start_tonic)
    m1 = note_name_to_midi(end_tonic)
    if m0 == m1:
        return [midi_to_note_name(m0)]
    step = 1 if m1 > m0 else -1
    forward = [midi_to_note_name(m) for m in range(m0, m1 + step, step)]
    if round_trip and len(forward) > 1:
        return forward + forward[-2::-1]
    return forward


def solfege(pattern: tuple[int, ...]) -> str:
    """반음 오프셋 패턴을 이동도 솔페지 문자열로 변환."""
    out = []
    for semi in pattern:
        base = semi % 12
        octave_up = "˙" * (semi // 12)
        out.append(_SOLFEGE.get(base, _SOLFEGE.get(semi, f"+{semi}")) + octave_up)
    return " ".join(out)


def _tone(freq: float, dur: float, samplerate: int) -> np.ndarray:
    """일렉트릭 피아노에 가까운 부드러운 배음 + 자연 감쇠 엔벨로프 단음."""
    n = max(1, int(samplerate * dur))
    t = np.arange(n) / samplerate
    wave = (
        np.sin(2 * np.pi * freq * t)
        + 0.28 * np.sin(2 * np.pi * 2 * freq * t)
        + 0.10 * np.sin(2 * np.pi * 3 * freq * t)
    )
    # 긴 지속음도 유지되면서 딱딱한 부저 느낌이 나지 않도록 완만한 피아노 감쇠 적용
    decay = 0.48 + 0.52 * np.exp(-2.0 * t / max(0.25, dur))
    wave *= decay * _envelope(n, samplerate)
    return (0.32 * wave).astype(np.float32)


def _envelope(n: int, samplerate: int) -> np.ndarray:
    """클릭 방지용 어택/릴리즈 엔벨로프."""
    env = np.ones(n, dtype=np.float32)
    a = min(int(samplerate * 0.015), n // 2)
    r = min(int(samplerate * 0.045), n // 2)
    if a > 0:
        env[:a] = np.linspace(0, 1, a)
    if r > 0:
        env[-r:] = np.linspace(1, 0, r)
    return env


def _glide(pattern: tuple[int, ...], tonic_hz: float, total_dur: float, samplerate: int) -> np.ndarray:
    """패턴 지점들을 연속적으로 미끄러지는 글라이드(사이렌)."""
    freqs = np.array([tonic_hz * 2.0 ** (s / 12.0) for s in pattern], dtype=np.float64)
    n = max(2, int(samplerate * total_dur))
    xp = np.linspace(0, n, freqs.size)
    inst_freq = np.interp(np.arange(n), xp, freqs)
    phase = 2 * np.pi * np.cumsum(inst_freq) / samplerate
    wave = np.sin(phase) * _envelope(n, samplerate)
    return (0.3 * wave).astype(np.float32)


def synthesize_cue_chord(
    scale, tonic_hz: float, samplerate: int = 44100, dur: float = 0.38
) -> np.ndarray:
    """반음 이동 시 코치가 피아노로 짚어주는 새 키의 으뜸화음 + 첫 발성음 큐."""
    is_minor = "minor" in getattr(scale, "key", "")
    chord_semis = [0, 3, 7] if is_minor else [0, 4, 7]
    first_semi = scale.pattern[0] if getattr(scale, "pattern", ()) else 0
    if first_semi not in chord_semis:
        chord_semis.append(first_semi)

    n = max(1, int(samplerate * dur))
    t = np.arange(n) / samplerate
    mix = np.zeros(n, dtype=np.float64)
    for semi in chord_semis:
        f = tonic_hz * 2.0 ** (semi / 12.0)
        weight = 1.15 if semi == first_semi else 0.75
        mix += weight * (
            np.sin(2 * np.pi * f * t) + 0.22 * np.sin(2 * np.pi * 2 * f * t)
        )

    decay = np.exp(-3.2 * t / max(0.2, dur))
    mix *= decay * _envelope(n, samplerate)
    peak = float(np.max(np.abs(mix))) or 1.0
    mono = (0.34 * mix / peak).astype(np.float32)
    return mono.reshape(-1, 1)


def synthesize(scale, tonic_hz: float, samplerate: int = 44100, tempo: float = 1.0) -> np.ndarray:
    """Scale을 토닉 주파수에서 가이드 톤 파형으로 합성한다.

    반환: (frames, 1) float32 (엔진 재생과 호환).
    """
    spd = float(np.clip(tempo, 0.5, 2.0))
    if scale.glide:
        mono = _glide(scale.pattern, tonic_hz, scale.total_dur / spd, samplerate)
        return mono.reshape(-1, 1)

    note_dur = scale.note_dur / spd
    gap = int(samplerate * (scale.gap / spd))
    silence = np.zeros(gap, dtype=np.float32)

    parts: list[np.ndarray] = []
    for semi in scale.pattern:
        freq = tonic_hz * 2.0 ** (semi / 12.0)
        parts.append(_tone(freq, note_dur, samplerate))
        if gap:
            parts.append(silence)
    mono = np.concatenate(parts) if parts else np.zeros(0, dtype=np.float32)
    return mono.reshape(-1, 1)


def synthesize_step(
    scale,
    tonic_hz: float,
    samplerate: int = 44100,
    tempo: float = 1.0,
    cue: bool = True,
) -> tuple[np.ndarray, float]:
    """연속 스케일 1단계 파형 합성: [예비 화음 큐 + 숨 고르기] + 본 스케일.

    반환: (pcm_frames_x_1, cue_lead_seconds)
    """
    spd = float(np.clip(tempo, 0.5, 2.0))
    body = synthesize(scale, tonic_hz, samplerate=samplerate, tempo=spd)
    if not cue:
        return body, 0.0

    cue_dur = 0.36 / np.sqrt(spd)
    breath_dur = 0.24 / np.sqrt(spd)
    chord = synthesize_cue_chord(scale, tonic_hz, samplerate=samplerate, dur=cue_dur)
    breath = np.zeros((int(samplerate * breath_dur), 1), dtype=np.float32)
    full = np.concatenate([chord, breath, body], axis=0)
    return full, float(cue_dur + breath_dur)
