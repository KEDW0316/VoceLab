"""순수 신호 처리 헬퍼 (numpy/scipy만 의존, UI/하드웨어 비의존).

UI·분석 양쪽에서 재사용하며 단위 테스트가 쉽도록 분리한다.
"""

from __future__ import annotations

import numpy as np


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
