"""순수 신호 처리 헬퍼 (numpy/scipy만 의존, UI/하드웨어 비의존).

UI·분석 양쪽에서 재사용하며 단위 테스트가 쉽도록 분리한다.
"""

from __future__ import annotations

import threading

import numpy as np

# Praat(parselmouth) C++ 엔진은 내부 전역 상태(Melder 등)를 공유해 멀티스레드 동시 호출 시
# 프로세스가 비정상 종료(exit 1)될 수 있으므로 모든 parselmouth 호출을 단일 락으로 직렬화한다.
PRAAT_LOCK = threading.Lock()


def envelope_downsample(
    mono: np.ndarray, samplerate: int, max_points: int = 4000
) -> tuple[np.ndarray, np.ndarray]:
    """min/max 엔벨로프로 파형을 다운샘플해 (x_seconds, y)를 반환한다.

    긴 녹음을 픽셀 수준으로 줄여 가볍게 렌더링하면서 피크 모양은 유지한다.
    """
    n = len(mono)
    if n <= max_points:
        x = np.arange(n) / samplerate
        return x, mono

    bucket = n // (max_points // 2)
    usable = (n // bucket) * bucket
    reshaped = mono[:usable].reshape(-1, bucket)
    mins = reshaped.min(axis=1)
    maxs = reshaped.max(axis=1)

    # min/max를 번갈아 배치해 엔벨로프 모양 유지
    y = np.empty(mins.size * 2, dtype=mono.dtype)
    y[0::2] = mins
    y[1::2] = maxs
    idx = np.repeat(np.arange(mins.size) * bucket, 2)
    x = idx / samplerate
    return x, y


def spectrum(
    mono: np.ndarray,
    samplerate: int,
    *,
    fmin: float = 50.0,
    fmax: float = 16000.0,
    n_out: int = 360,
    floor_db: float = -100.0,
) -> tuple[list[float], list[float]]:
    """프로 오디오 RTA(EQ 분석기)용 고해상도 로그 주파수 크기 스펙트럼.

    - 최대 8192 샘플 Hann 창 + 최소 16384 포인트 제로패딩 rFFT를 사용해 저역 배음(H1, H2…)부터
      고역 포먼트·배음까지 세밀하게 분해한다.
    - 풀스케일 사인(진폭 1.0) 피크가 ≈0 dBFS가 되도록 절대 보정한다.
    - 저주파 구간은 보간하고, 한 로그 구간에 여러 FFT 빈이 들어가는 고주파 구간은 구간 피크(max)를
      취해 날카로운 배음 피크가 누락되지 않도록 한다(Voxengo SPAN / FabFilter Pro-Q 방식).
    """
    mono = np.asarray(mono, dtype=np.float64)
    if mono.size < 256:
        return [], []

    n_win = min(8192, mono.size)
    seg = mono[-n_win:]
    seg = seg - np.mean(seg)
    window = np.hanning(n_win)
    n_fft = max(16384, 1 << int(np.ceil(np.log2(n_win))))

    mag = np.abs(np.fft.rfft(seg * window, n=n_fft))
    freqs = np.fft.rfftfreq(n_fft, d=1.0 / samplerate)

    # 절대 dBFS: Hann 창 coherent gain = 0.5 → 단측 스펙트럼 풀스케일 사인 피크 = n_win / 4
    ref = n_win / 4.0
    db = 20.0 * np.log10(mag / ref + 1e-12)
    np.clip(db, floor_db, 6.0, out=db)

    nyq_cap = min(fmax, float(freqs[-1]))
    if nyq_cap <= fmin:
        return [], []

    keep = (freqs >= fmin * 0.8) & (freqs <= nyq_cap * 1.05)
    if not keep.any():
        return [], []
    f_sub = freqs[keep]
    d_sub = db[keep]

    target = np.logspace(np.log10(fmin), np.log10(nyq_cap), n_out)
    interp = np.interp(target, f_sub, d_sub)

    # 로그 간격이 FFT 빈 간격보다 넓어지는 중·고역에서는 구간 내 최대값을 반영해 배음 피크 보존
    edges = np.empty(n_out + 1, dtype=np.float64)
    edges[1:-1] = np.sqrt(target[:-1] * target[1:])
    edges[0] = fmin
    edges[-1] = nyq_cap
    idx_lo = np.searchsorted(f_sub, edges[:-1], side="left")
    idx_hi = np.searchsorted(f_sub, edges[1:], side="right")

    out_db = interp.copy()
    for i in range(n_out):
        lo, hi = int(idx_lo[i]), int(idx_hi[i])
        if hi - lo >= 2:
            out_db[i] = max(out_db[i], float(np.max(d_sub[lo:hi])))

    return [round(float(x), 1) for x in target], [round(float(y), 2) for y in out_db]


def time_stretch(
    mono: np.ndarray, rate: float, samplerate: int = 44100
) -> np.ndarray:
    """음정(피치)을 그대로 유지한 채 재생 속도를 조절하는 WSOLA 타임스트레치.

    rate < 1.0 이면 느리게(예: 0.75x, 0.5x), rate > 1.0 이면 빠르게.
    보컬 발성의 온셋·음정 흔들림·비브라토를 음정 변화 없이 천천히 들어볼 때 사용한다.
    """
    x = np.asarray(mono, dtype=np.float32)
    if x.ndim == 2:
        x = x[:, 0]
    if x.size == 0 or abs(rate - 1.0) < 0.02:
        return x

    rate = float(np.clip(rate, 0.4, 2.0))
    win = max(256, int(round(0.036 * samplerate)))  # ~36ms 창 (남/여 기본주파수 2~6주기 포함)
    if win % 2 == 1:
        win += 1
    if x.size <= win * 2:
        # 매우 짧은 신호는 단순 선형 보간 길이만 맞춤
        out_len = max(1, int(round(x.size / rate)))
        return np.interp(
            np.linspace(0, x.size - 1, out_len), np.arange(x.size), x
        ).astype(np.float32)

    hop_s = win // 2  # 합성 홉 (50% overlap → Hann COLA 조건 만족)
    hop_a = hop_s * rate  # 분석 홉
    tol = max(32, int(round(0.012 * samplerate)))  # ±12ms 위상 정렬 탐색 범위
    window = np.hanning(win).astype(np.float32)

    out_len = int(round(x.size / rate)) + win
    out = np.zeros(out_len, dtype=np.float32)
    norm = np.zeros(out_len, dtype=np.float32)

    pos_a = 0.0
    pos_s = 0
    prev_natural: np.ndarray | None = None

    while pos_s + win < out_len and int(pos_a) + win < x.size:
        center = int(round(pos_a))
        if prev_natural is not None and prev_natural.size == win:
            lo = max(0, center - tol)
            hi = min(x.size - win, center + tol)
            if hi > lo:
                # 4배 데시메이션 상관으로 빠르게 최적 위상 오프셋 탐색
                ref_d = prev_natural[::4]
                ref_energy = float(np.dot(ref_d, ref_d))
                if ref_energy > 1e-8:
                    search = x[lo : hi + win : 4]
                    corr = np.correlate(search, ref_d, mode="valid")
                    best = int(np.argmax(corr)) * 4
                    center = min(hi, lo + best)

        frame = x[center : center + win]
        out[pos_s : pos_s + win] += frame * window
        norm[pos_s : pos_s + win] += window

        nat_start = center + hop_s
        if nat_start + win <= x.size:
            prev_natural = x[nat_start : nat_start + win]
        else:
            prev_natural = None

        pos_a += hop_a
        pos_s += hop_s

    valid = norm > 1e-4
    out[valid] /= norm[valid]
    trimmed_len = min(out_len, max(1, int(round(x.size / rate))))
    return np.clip(out[:trimmed_len], -1.0, 1.0).astype(np.float32)


def representative_window(
    mono: np.ndarray, samplerate: int, max_sec: float = 12.0
) -> np.ndarray:
    """긴 녹음에서 지표 분석용 '대표 구간'을 고른다."""
    mono = np.asarray(mono, dtype=np.float64)
    w = int(max_sec * samplerate)
    if mono.size <= w:
        return mono
    hop = max(1, int(0.1 * samplerate))
    nh = mono.size // hop
    energy = (mono[: nh * hop].reshape(nh, hop) ** 2).sum(axis=1)
    win_hops = max(1, w // hop)
    if win_hops >= nh:
        return mono[:w]
    csum = np.concatenate([[0.0], np.cumsum(energy)])
    win_energy = csum[win_hops:] - csum[:-win_hops]
    start = int(np.argmax(win_energy)) * hop
    return mono[start : start + w]


def detect_pitch(
    mono: np.ndarray,
    samplerate: int,
    *,
    fmin: float = 65.0,
    fmax: float = 1200.0,
    rms_gate: float = 0.004,
) -> float | None:
    """자기상관 기반 실시간 F0(Hz) 추정. 명확한 피치가 없으면 None."""
    x = np.asarray(mono, dtype=np.float64)
    if x.size < 1024:
        return None
    x = x[-4096:]
    x = x - x.mean()
    rms = float(np.sqrt(np.mean(x * x)))
    if rms < rms_gate:
        return None

    corr = np.correlate(x, x, mode="full")[x.size - 1 :]
    if corr[0] <= 0:
        return None
    lag_min = max(1, int(samplerate / fmax))
    lag_max = min(int(samplerate / fmin), corr.size - 2)
    if lag_max <= lag_min:
        return None

    peak = int(np.argmax(corr[lag_min:lag_max])) + lag_min
    if corr[peak] / corr[0] < 0.3:
        return None

    a, b, c = corr[peak - 1], corr[peak], corr[peak + 1]
    denom = a - 2 * b + c
    shift = 0.5 * (a - c) / denom if denom != 0 else 0.0
    f0 = samplerate / (peak + shift)
    if not (fmin <= f0 <= fmax):
        return None
    return float(f0)


# --- 장기 평균 스펙트럼(LTAS) 기반 밴드 측정 --------------------------------


def ltas(mono: np.ndarray, samplerate: int, *, nperseg: int = 2048) -> tuple[np.ndarray, np.ndarray]:
    """Welch 평균 파워 스펙트럼을 계산해 (freqs, power)를 반환한다."""
    from scipy.signal import welch

    n = min(nperseg, len(mono))
    n = max(64, 1 << int(np.floor(np.log2(max(n, 64)))))
    freqs, power = welch(mono.astype(np.float64), fs=samplerate, nperseg=n)
    return freqs, power


def _band_sum(freqs, power, lo, hi) -> float:
    mask = (freqs >= lo) & (freqs < hi)
    return float(power[mask].sum()) if mask.any() else 0.0


def _band_max(freqs, power, lo, hi) -> float:
    mask = (freqs >= lo) & (freqs < hi)
    return float(power[mask].max()) if mask.any() else 0.0


def _safe_db(ratio: float) -> float | None:
    if ratio <= 0:
        return None
    return 10.0 * np.log10(ratio)


def alpha_ratio(freqs: np.ndarray, power: np.ndarray) -> float | None:
    low = _band_sum(freqs, power, 50, 1000)
    high = _band_sum(freqs, power, 1000, 5000)
    return _safe_db(high / low) if low > 0 else None


def hammarberg_index(freqs: np.ndarray, power: np.ndarray) -> float | None:
    low = _band_max(freqs, power, 0, 2000)
    high = _band_max(freqs, power, 2000, 5000)
    return _safe_db(low / high) if high > 0 else None


def singing_power_ratio(freqs: np.ndarray, power: np.ndarray) -> float | None:
    low = _band_max(freqs, power, 0, 2000)
    high = _band_max(freqs, power, 2000, 4000)
    return _safe_db(low / high) if high > 0 else None


# --- 비브라토 분석 -----------------------------------------------------------


def vibrato_from_contour(
    f0_hz: np.ndarray, dt: float
) -> tuple[float | None, float | None]:
    f0 = np.asarray(f0_hz, dtype=np.float64).copy()
    f0[f0 <= 0] = np.nan

    voiced = ~np.isnan(f0)
    if voiced.sum() < 8:
        return None, None

    start, length = _longest_true_run(voiced)
    if length * dt < 0.3:
        return None, None
    seg = f0[start : start + length]

    semitones = 12.0 * np.log2(seg / np.nanmedian(seg))

    n = semitones.size
    window = np.hanning(n)
    spec = np.abs(np.fft.rfft(semitones * window))
    fft_freqs = np.fft.rfftfreq(n, d=dt)
    band = (fft_freqs >= 3.0) & (fft_freqs <= 9.0)
    if not band.any() or spec[band].max() <= 0:
        return None, None

    band_idx = np.flatnonzero(band)
    rate = float(fft_freqs[band_idx[np.argmax(spec[band])]])

    spec_raw = np.fft.rfft(semitones)
    spec_raw[~band] = 0.0
    filtered = np.fft.irfft(spec_raw, n=n)
    extent = float(2.0 * np.sqrt(2.0) * np.std(filtered))
    return rate, extent


def _longest_true_run(mask: np.ndarray) -> tuple[int, int]:
    best_start = best_len = 0
    cur_start = cur_len = 0
    for i, v in enumerate(mask):
        if v:
            if cur_len == 0:
                cur_start = i
            cur_len += 1
            if cur_len > best_len:
                best_len, best_start = cur_len, cur_start
        else:
            cur_len = 0
    return best_start, best_len


# --- 실시간 포먼트 찾기 & 성도 공명 포락선(LPC) · 배음 동조 분석 ---------------


def lpc_envelope(
    mono: np.ndarray,
    samplerate: int,
    *,
    max_freq: float = 5200.0,
    n_out: int = 120,
    order: int = 12,
    floor_db: float = -100.0,
) -> tuple[list[float], list[float]]:
    """최근 오디오 프레임에서 성도 공명 곡선(LPC Spectral Envelope)을 추출한다.

    11kHz 대역으로 다운샘플 후 전극(all-pole) LPC 모델을 풀어 배음 빗살을 제거한
    부드러운 성도 포먼트 포락선을 절대 dBFS 스케일에 맞춰 반환한다.
    """
    from scipy.linalg import solve_toeplitz
    from scipy.signal import resample_poly

    x = np.asarray(mono, dtype=np.float64)
    if x.size < 1024:
        return [], []

    n_win = min(8192, x.size)
    seg = x[-n_win:] - np.mean(x[-n_win:])
    rms = float(np.sqrt(np.mean(seg * seg)))
    if rms < 0.002:
        return [], []

    # 44.1kHz → ~11.025kHz (Nyquist ~5.5kHz) 다운샘플해 F1~F5 대역에 LPC 차수를 집중
    decim = max(1, int(round(samplerate / 11025.0)))
    ds = resample_poly(seg, 1, decim) if decim > 1 else seg
    fs_ds = samplerate / decim
    if ds.size <= order + 8:
        return [], []

    # 프리엠퍼시스(+6dB/oct)로 고역 포먼트(F2, F3) 해상도를 확보한 뒤 마지막에 기울기 복원
    pre = np.append(ds[0], ds[1:] - 0.95 * ds[:-1]) * np.hanning(ds.size)
    r_ac = np.correlate(pre, pre, mode="full")[pre.size - 1 : pre.size + order]
    if r_ac[0] <= 1e-12:
        return [], []
    # 수치 안정성을 위한 미세 대각 로딩
    r_ac[0] *= 1.0001
    try:
        coeffs = solve_toeplitz(r_ac[:-1], r_ac[1:])
    except Exception:  # noqa: BLE001
        return [], []

    a = np.concatenate([[1.0], -coeffs])
    nyq = min(max_freq, fs_ds * 0.48)
    if nyq <= 120.0:
        return [], []

    target_f = np.logspace(np.log10(80.0), np.log10(nyq), n_out)
    # 주파수 응답 1 / |A(e^{-j w})| 및 프리엠퍼시스 역보정 |1 - 0.95 e^{-j w}|^{-1}
    w = 2.0 * np.pi * target_f / fs_ds
    k_idx = np.arange(a.size)[:, None]
    denom = np.abs(np.sum(a[:, None] * np.exp(-1j * k_idx * w), axis=0)) + 1e-9
    de_emph = np.abs(1.0 - 0.95 * np.exp(-1j * w)) + 0.05
    raw_db = 20.0 * np.log10(1.0 / (denom * de_emph) + 1e-12)

    # 실제 FFT 스펙트럼의 상위 배음 피크 높이에 포락선 레벨을 정합
    fft_mag = np.abs(np.fft.rfft(seg * np.hanning(n_win), n=8192))
    fft_f = np.fft.rfftfreq(8192, d=1.0 / samplerate)
    fft_db = 20.0 * np.log10(fft_mag / (n_win / 4.0) + 1e-12)
    band = (fft_f >= 120.0) & (fft_f <= nyq)
    if band.any():
        ref_rta = np.interp(target_f, fft_f[band], fft_db[band])
        offset = float(np.percentile(ref_rta - raw_db, 90))
        env_db = np.clip(raw_db + offset, floor_db, 6.0)
    else:
        env_db = np.clip(raw_db, floor_db, 6.0)

    return [round(float(f), 1) for f in target_f], [round(float(v), 2) for v in env_db]


def harmonic_formant_tuning(
    f0: float | None,
    f1: float | None,
    f2: float | None,
    tolerance_semitones: float = 1.6,
) -> tuple[str | None, int | None]:
    """보컬 음향학(Formant Tuning): 배음(H1~H5)과 포먼트(F1, F2)의 동조 여부 판별.

    F1 ≈ H1(우프/두성 동조), F1 ≈ H2(벨팅/오픈 체스트 증폭), F2 ≈ H3/H4(세컨드 브릿지/링 동조) 등
    가장 가깝게 맞물린 쌍이 tolerance_semitones 이내이면 ('F1≈H2', 2) 형태로 반환한다.
    """
    if not f0 or f0 < 65.0:
        return None, None

    best_label: str | None = None
    best_h: int | None = None
    best_dist = tolerance_semitones

    candidates: list[tuple[str, float, tuple[int, ...]]] = []
    if f1 and 180.0 <= f1 <= 1300.0:
        candidates.append(("F1", f1, (1, 2, 3)))
    if f2 and 600.0 <= f2 <= 3200.0:
        candidates.append(("F2", f2, (2, 3, 4, 5)))

    for fname, fval, harmonics in candidates:
        for h in harmonics:
            hf = f0 * h
            dist = abs(12.0 * np.log2(fval / hf))
            if dist <= best_dist:
                best_dist = dist
                best_label = f"{fname}≈H{h}"
                best_h = h

    return best_label, best_h


def detect_formants_live(
    mono: np.ndarray,
    samplerate: int,
    *,
    max_formant: float = 5000.0,
    rms_gate: float = 0.0025,
) -> dict:
    """실시간 오디오(유성 발성 및 무성 속삭임 모두 지원)에서 F1·F2·F3와 공명 포락선을 추출한다.

    max_formant: 성도 길이 기준 포먼트 상한 (남성 평균 ~5000Hz, 여성 평균 ~5500Hz).
    """
    x = np.asarray(mono, dtype=np.float64)
    empty = {
        "f1": None,
        "f2": None,
        "f3": None,
        "f0": None,
        "voiced": False,
        "tuning": None,
        "tuning_harmonic": None,
        "env_freqs": [],
        "env_db": [],
    }
    if x.size < int(samplerate * 0.06):
        return empty

    tail = x[-min(x.size, int(samplerate * 0.16)) :]
    tail = tail - np.mean(tail)
    rms = float(np.sqrt(np.mean(tail * tail)))
    if rms < rms_gate:
        return empty

    f1 = f2 = f3 = f0 = None
    voiced = False
    ceiling = float(np.clip(max_formant, 4200.0, 6200.0))

    try:
        import parselmouth as pm
        from parselmouth.praat import call

        with PRAAT_LOCK:
            snd = pm.Sound(tail, sampling_frequency=samplerate)
            # 1) 유성 여부 및 F0 확인 (무성 속삭임이면 voiced=False, f0=None)
            pitch = snd.to_pitch(0.01, 65.0, 1000.0)
            pf = pitch.selected_array["frequency"]
            v_frames = pf[pf > 0]
            if v_frames.size > 0:
                f0 = float(np.median(v_frames))
                voiced = True

            # 2) Praat Burg LPC로 F1~F3 중앙값 및 대역폭 검증
            fm = call(snd, "To Formant (burg)", 0.015, 5, ceiling, 0.025, 50.0)
            vals: list[float | None] = []
            bws: list[float | None] = []
            for idx in (1, 2, 3):
                v = call(fm, "Get quantile", idx, 0, 0, "Hertz", 0.5)
                bw = call(fm, "Get bandwidth at time", idx, snd.duration * 0.5, "Hertz", "Linear")
                v_ok = None if (v is None or np.isnan(v) or np.isinf(v)) else float(v)
                bw_ok = None if (bw is None or np.isnan(bw) or np.isinf(bw)) else float(bw)
                vals.append(v_ok)
                bws.append(bw_ok)

        # 생리학적 보컬 포먼트 범위 및 대역폭 필터링
        if vals[0] and 180.0 <= vals[0] <= 1250.0 and (bws[0] is None or bws[0] < 550.0):
            f1 = round(vals[0], 1)
        if vals[1] and 550.0 <= vals[1] <= 3300.0 and (bws[1] is None or bws[1] < 650.0):
            if f1 is None or vals[1] > f1 + 140.0:
                f2 = round(vals[1], 1)
        if vals[2] and 1650.0 <= vals[2] <= 4600.0 and (bws[2] is None or bws[2] < 800.0):
            if f2 is None or vals[2] > f2 + 220.0:
                f3 = round(vals[2], 1)
    except Exception:  # noqa: BLE001
        pass

    env_freqs, env_db = lpc_envelope(
        tail, samplerate, max_freq=ceiling, order=12 if ceiling <= 5200 else 11
    )
    tuning, tuning_h = harmonic_formant_tuning(f0, f1, f2)

    return {
        "f1": f1,
        "f2": f2,
        "f3": f3,
        "f0": round(f0, 1) if f0 else None,
        "voiced": voiced,
        "tuning": tuning,
        "tuning_harmonic": tuning_h,
        "env_freqs": env_freqs,
        "env_db": env_db,
    }
