"""실시간 스펙트럼(분석기) 테스트 — dsp.spectrum + 엔진 링버퍼 + webapp."""

import numpy as np

from vocelab.audio.engine import AudioEngine
from vocelab.dsp import spectrum
from vocelab.webapp import Api

SR = 44100


def test_spectrum_peak_at_tone():
    t = np.arange(SR) / SR
    sig = np.sin(2 * np.pi * 1000 * t).astype("float32")
    freqs, db = spectrum(sig, SR)
    assert len(freqs) == len(db) > 0
    # 0 dB 정규화 후 로그 보간이라 피크는 0에 근접(정확히 0은 아닐 수 있음)
    assert max(db) > -6.0
    peak_freq = freqs[int(np.argmax(db))]
    assert abs(peak_freq - 1000) < 150


def test_spectrum_log_frequency_increasing():
    t = np.arange(SR) / SR
    freqs, _ = spectrum(np.sin(2 * np.pi * 440 * t).astype("float32"), SR)
    assert all(freqs[i] < freqs[i + 1] for i in range(len(freqs) - 1))
    assert freqs[0] >= 50 and freqs[-1] <= 16000


def test_spectrum_empty_for_tiny_input():
    assert spectrum(np.zeros(10, dtype="float32"), SR) == ([], [])


def test_engine_recent_ringbuffer():
    eng = AudioEngine()
    eng._recent_max = 100
    for _ in range(5):
        eng._push_recent(np.ones(30, dtype="float32"))
    assert eng.recent_samples().size == 100  # 30*5=150 → 최근 100만 유지


def test_api_get_spectrum_shape(monkeypatch):
    api = Api()
    t = np.arange(4096) / SR
    monkeypatch.setattr(
        api.engine, "recent_samples", lambda: np.sin(2 * np.pi * 800 * t).astype("float32")
    )
    out = api.get_spectrum()
    assert set(out) == {"freqs", "db"}
    assert len(out["freqs"]) == len(out["db"]) > 0


def test_api_get_spectrum_empty_when_no_audio(monkeypatch):
    api = Api()
    monkeypatch.setattr(api.engine, "recent_samples", lambda: np.zeros(0, dtype="float32"))
    assert api.get_spectrum() == {"freqs": [], "db": []}


# ---- 실시간 음정 검출 ----------------------------------------------------
from vocelab.dsp import detect_pitch
from vocelab.synth import freq_to_note


def test_detect_pitch_on_tone():
    t = np.arange(SR) / SR
    sig = (0.5 * np.sin(2 * np.pi * 220 * t)).astype("float32")
    f0 = detect_pitch(sig, SR)
    assert f0 is not None and abs(f0 - 220) < 3


def test_detect_pitch_silence_returns_none():
    assert detect_pitch(np.zeros(4096, dtype="float32"), SR) is None


def test_detect_pitch_voiced_male_range():
    t = np.arange(SR) / SR
    sig = (0.4 * np.sin(2 * np.pi * 110 * t) + 0.2 * np.sin(2 * np.pi * 220 * t)).astype("float32")
    f0 = detect_pitch(sig, SR)
    assert f0 is not None and abs(f0 - 110) < 3


def test_freq_to_note_a4():
    name, octave, cents = freq_to_note(440.0)
    assert name == "A" and octave == 4 and abs(cents) <= 1


def test_freq_to_note_c4_and_cents():
    name, octave, _ = freq_to_note(261.63)
    assert name == "C" and octave == 4
    # 약간 높은 A4 → +cents
    _, _, cents = freq_to_note(444.0)
    assert cents > 0


def test_api_get_pitch_praat(monkeypatch):
    from vocelab.webapp import Api
    api = Api()
    t = np.arange(8192) / SR
    sig = (0.5 * np.sin(2 * np.pi * 220 * t)).astype("float32")  # 220Hz = A3
    monkeypatch.setattr(api.engine, "recent_samples", lambda: sig)
    out = api.get_pitch()
    assert out["hz"] is not None and abs(out["hz"] - 220) < 4
    assert out["note"] == "A" and out["octave"] == 3


# ---- 대표 구간 선택 ------------------------------------------------------
from vocelab.dsp import representative_window


def test_representative_window_short_passthrough():
    sig = np.ones(SR, dtype="float32")  # 1초
    assert representative_window(sig, SR, max_sec=12).size == SR


def test_representative_window_picks_loud_segment():
    # 30초: 앞뒤 조용, 중앙 5초만 큰 소리 → 대표구간이 그 큰 부분을 포함
    n = 30 * SR
    sig = (0.001 * np.random.randn(n)).astype("float64")
    lo, hi = 12 * SR, 17 * SR
    sig[lo:hi] += 0.5 * np.sin(2 * np.pi * 220 * np.arange(hi - lo) / SR)
    seg = representative_window(sig, SR, max_sec=8)
    assert seg.size == 8 * SR
    # 대표구간 RMS가 전체 RMS보다 확실히 큼(조용한 부분 회피)
    assert np.sqrt(np.mean(seg**2)) > np.sqrt(np.mean(sig**2))


def test_time_stretch_preserves_pitch():
    from vocelab.dsp import time_stretch

    t = np.arange(int(SR * 0.6)) / SR
    sig = (0.5 * np.sin(2 * np.pi * 220.0 * t)).astype("float32")
    slow = time_stretch(sig, 0.5, samplerate=SR)
    # 0.5배속이면 길이는 약 2배가 되고 기본주파수(220Hz)는 그대로 유지되어야 함
    assert abs(len(slow) - len(sig) * 2) < SR * 0.05
    f0 = detect_pitch(slow[int(SR * 0.2) : int(SR * 0.8)], SR)
    assert f0 is not None and abs(f0 - 220.0) < 5.0


def test_detect_formants_live_voiced_and_whisper():
    from scipy.signal import lfilter
    from vocelab.dsp import detect_formants_live, harmonic_formant_tuning

    # 1) 동조 헬퍼: F0=365Hz(F#4), F1=730Hz(≈2*F0) → F1≈H2 감지
    label, h_num = harmonic_formant_tuning(365.0, 730.0, 1150.0)
    assert label == "F1≈H2" and h_num == 2

    # 2) 합성 모음 /a/ (F1=730Hz, F2=1090Hz, F3=2440Hz) — 유성 발성(220Hz)
    t = np.arange(int(SR * 0.18)) / SR
    src = sum(((-1) ** k) * np.sin(2 * np.pi * k * 220.0 * t) / k for k in range(1, 45))
    sig = src.copy()
    for fc, bw in [(730, 80), (1090, 100), (2440, 140), (3400, 180), (4400, 220)]:
        r = np.exp(-np.pi * bw / SR)
        theta = 2 * np.pi * fc / SR
        b0 = 1.0 - 2 * r * np.cos(theta) + r * r
        sig = lfilter([b0], [1.0, -2 * r * np.cos(theta), r * r], sig)
    sig = np.append(sig[0], np.diff(sig))
    sig = (0.4 * sig / np.max(np.abs(sig))).astype("float32")

    res = detect_formants_live(sig, SR, max_formant=5000.0)
    assert res["voiced"] is True
    assert res["f1"] is not None and abs(res["f1"] - 730.0) < 80.0
    assert res["f2"] is not None and abs(res["f2"] - 1090.0) < 120.0
    assert len(res["env_freqs"]) == len(res["env_db"]) > 50

    # 3) 무음 입력 시 포먼트 없음 반환
    silent = detect_formants_live(np.zeros(4096, dtype="float32"), SR)
    assert silent["f1"] is None and silent["env_freqs"] == []

    # 4) 통합 직렬 폴링 엔드포인트 get_live_frame 동작 검증
    api = Api()
    api.engine._push_recent(sig)
    frame = api.get_live_frame(include_formants=True, max_formant=5000.0)
    assert set(frame) >= {"rms", "peak", "playing", "freqs", "db", "pitch", "formant"}
    assert frame["pitch"]["hz"] is not None
    assert frame["formant"]["f1"] is not None



