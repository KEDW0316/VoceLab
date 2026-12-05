"""녹음·재생 엔진.

오디오 인터페이스에서 저지연으로 녹음하고, 멈추는 즉시 재생·구간 반복(A–B)·실시간 볼륨 조절·
자동 음량 보정(Auto-Level)을 수행한다. UI 프레임워크에 비의존(순수 파이썬)이며
sounddevice는 지연 import 하여 하드웨어 없이 단위 테스트가 가능하다.
"""

from __future__ import annotations

import threading

import numpy as np


class AudioEngine:
    """오디오 인터페이스 기반 녹음/재생 엔진."""

    def __init__(self, samplerate: int = 44100, channels: int = 1) -> None:
        self.samplerate = samplerate
        self.channels = channels

        self._stream = None  # sd.InputStream (녹음 중일 때만)
        self._out_stream = None  # sd.OutputStream (재생 중일 때만)
        self._guide_playing = False  # 스케일 가이드 재생 중 여부 (동시 녹음 허용)
        self._monitor_stream = None  # sd.InputStream (상시 모니터: 스펙트럼/피치용)
        self._frames: list[np.ndarray] = []
        self._lock = threading.Lock()
        self._stream_lock = threading.Lock()
        self._level = 0.0
        self._peak = 0.0

        # 실시간 볼륨/게인 설정 (재생 중에도 콜백에서 즉시 반영)
        self.playback_gain: float = 1.0  # 0.0 ~ 2.0 (최대 +6 dB)
        self.guide_gain: float = 0.45  # 가이드 톤 기본 볼륨 (귀 보호를 위해 적당한 레벨로 시작)
        self.auto_level: bool = False  # 작은 발성 녹음을 적정 레벨(-3 dBFS)로 자동 보정

        # 실시간 8192 FFT 스펙트럼 & 저음 피치 안정화를 위한 최근 모노 샘플 링버퍼 (~370ms)
        self._recent = np.zeros(0, dtype="float32")
        self._recent_max = 16384

        self.last_recording: np.ndarray | None = None

    # ---- 상태 ---------------------------------------------------------------
    @property
    def is_recording(self) -> bool:
        return self._stream is not None

    @property
    def is_playing(self) -> bool:
        return self._out_stream is not None

    @property
    def current_level(self) -> float:
        """가장 최근 오디오 블록의 RMS(0.0~1.0). 레벨미터용."""
        return self._level

    @property
    def current_peak(self) -> float:
        """가장 최근 오디오 블록의 피크 진폭(0.0~1.0). 클리핑 감지·dBFS 미터용."""
        return self._peak

    def _push_recent(self, mono: np.ndarray) -> None:
        """최근 모노 샘플 링버퍼 갱신 (락 안에서 호출)."""
        self._recent = np.concatenate([self._recent, np.asarray(mono, dtype="float32")])
        if self._recent.size > self._recent_max:
            self._recent = self._recent[-self._recent_max :]

    def recent_samples(self) -> np.ndarray:
        """실시간 스펙트럼용 최근 모노 샘플 복사본."""
        with self._lock:
            return self._recent.copy()

    # ---- 상시 모니터 (녹음 안 할 때도 스펙트럼이 흐르도록) -------------------
    def start_monitor(self, device: int | None = None) -> None:
        with self._stream_lock:
            if self.is_recording or self._monitor_stream is not None:
                return
            import sounddevice as sd

            def callback(indata, frames, time_info, status):  # noqa: ANN001
                mono = indata[:, 0] if indata.ndim == 2 else indata
                with self._lock:
                    self._push_recent(mono)
                self._level = float(np.sqrt(np.mean(np.square(indata))))
                self._peak = float(np.max(np.abs(indata))) if indata.size else 0.0

            self._monitor_stream = sd.InputStream(
                samplerate=self.samplerate, channels=1, device=device, callback=callback
            )
            self._monitor_stream.start()

    def stop_monitor(self) -> None:
        with self._stream_lock:
            self._stop_monitor_unlocked()

    def _stop_monitor_unlocked(self) -> None:
        if self._monitor_stream is not None:
            try:
                self._monitor_stream.stop()
                self._monitor_stream.close()
            except Exception:  # noqa: BLE001
                pass
            self._monitor_stream = None
        if not self.is_recording:
            self._level = 0.0
            self._peak = 0.0

    # ---- 녹음 ---------------------------------------------------------------
    def start_recording(
        self, device: int | None = None, channels: int | None = None
    ) -> None:
        if self.is_recording:
            raise RuntimeError("이미 녹음 중입니다.")

        import sounddevice as sd

        with self._stream_lock:
            if not self._guide_playing:
                self._stop_playback_unlocked()
            self._stop_monitor_unlocked()
            ch = channels or self.channels
            self._frames = []
            self._recent = np.zeros(0, dtype="float32")
            self._level = 0.0
            self._peak = 0.0

            def callback(indata, frames, time_info, status):  # noqa: ANN001
                mono = indata[:, 0] if indata.ndim == 2 else indata
                with self._lock:
                    self._frames.append(indata.copy())
                    self._push_recent(mono)
                self._level = float(np.sqrt(np.mean(np.square(indata))))
                self._peak = float(np.max(np.abs(indata))) if indata.size else 0.0

            self._stream = sd.InputStream(
                samplerate=self.samplerate,
                channels=ch,
                device=device,
                callback=callback,
            )
            self._stream.start()

    def stop_recording(self) -> np.ndarray:
        if not self.is_recording:
            raise RuntimeError("녹음 중이 아닙니다.")

        stream = self._stream
        self._stream = None
        stream.stop()
        stream.close()
        self._level = 0.0
        self._peak = 0.0

        with self._lock:
            data = (
                np.concatenate(self._frames, axis=0)
                if self._frames
                else np.zeros((0, self.channels), dtype="float32")
            )
            self._frames = []

        self.last_recording = data
        return data

    # ---- 재생 ---------------------------------------------------------------
    @staticmethod
    def _fill_block(
        data: np.ndarray,
        start: int,
        frames: int,
        loop: bool,
        loop_start: int = 0,
    ) -> tuple[np.ndarray, int, int, bool]:
        """재생 콜백용 블록 채우기. (block, next_pos, filled, stop)를 반환.

        loop면 끝에서 loop_start로 되감고(구간 반복 지원), 아니면 데이터 소진 시 stop=True.
        """
        n = len(data)
        ch = data.shape[1]
        out = np.zeros((frames, ch), dtype="float32")
        if n == 0:
            return out, 0, 0, True
        wrap_to = max(0, min(loop_start, n - 1))
        i, filled = start, 0
        while filled < frames:
            if i >= n:
                if loop:
                    i = wrap_to
                else:
                    break
            take = min(frames - filled, n - i)
            out[filled : filled + take] = data[i : i + take]
            i += take
            filled += take
        return out, i, filled, (filled < frames and not loop)

    @staticmethod
    def _norm_factor(pcm: np.ndarray, target_peak: float = 0.707, max_boost: float = 8.0) -> float:
        """작은 발성 테이크를 -3 dBFS 근처로 올리되 무음/잡음 과증폭은 max_boost(+18 dB)로 제한."""
        peak = float(np.max(np.abs(pcm))) if pcm.size else 0.0
        if peak < 1e-4:
            return 1.0
        return float(min(max_boost, target_peak / peak))

    def play(
        self,
        data: np.ndarray | None = None,
        device: int | None = None,
        loop: bool = False,
        start_frame: int = 0,
        end_frame: int | None = None,
        *,
        is_guide: bool = False,
    ) -> None:
        """버퍼를 즉시 재생한다 (A–B 구간 시킹/반복 및 실시간 볼륨 지원)."""
        import sounddevice as sd

        buf = self.last_recording if data is None else data
        if buf is None or len(buf) == 0:
            return

        self.stop_playback()
        pcm = np.asarray(buf, dtype="float32")
        if pcm.ndim == 1:
            pcm = pcm.reshape(-1, 1)

        total = len(pcm)
        start = int(max(0, min(start_frame, total - 1)))
        if end_frame is not None and end_frame > start:
            stop_at = int(min(total, end_frame))
            region_pcm = pcm[:stop_at]
            loop_origin = start
        else:
            region_pcm = pcm
            loop_origin = 0

        norm = (
            self._norm_factor(region_pcm[start:])
            if (not is_guide and self.auto_level)
            else 1.0
        )
        pos = {"i": start}

        self._guide_playing = bool(is_guide)

        def callback(outdata, frames, time_info, status):  # noqa: ANN001
            raw_block, pos["i"], filled, stop = self._fill_block(
                region_pcm, pos["i"], frames, loop, loop_start=loop_origin
            )
            gain = (self.guide_gain if is_guide else self.playback_gain) * norm
            if gain == 1.0:
                outdata[:] = raw_block
            else:
                np.clip(raw_block * gain, -1.0, 1.0, out=outdata)
            if not self.is_recording:
                with self._lock:
                    # 녹음 중에는 마이크 입력만 스펙트럼/피치에 반영 (가이드음 혼입 방지)
                    self._push_recent(raw_block[:filled, 0])
            if stop:
                raise sd.CallbackStop

        self._out_stream = sd.OutputStream(
            samplerate=self.samplerate,
            channels=pcm.shape[1],
            device=device,
            callback=callback,
            finished_callback=self._on_playback_finished,
        )
        self._out_stream.start()

    def _on_playback_finished(self) -> None:
        self._out_stream = None
        self._guide_playing = False

    def stop_playback(self) -> None:
        with self._stream_lock:
            self._stop_playback_unlocked()

    def _stop_playback_unlocked(self) -> None:
        import sounddevice as sd

        self._guide_playing = False
        if self._out_stream is not None:
            try:
                self._out_stream.stop()
                self._out_stream.close()
            except Exception:  # noqa: BLE001
                pass
            self._out_stream = None
        sd.stop()

    # ---- 저장 ---------------------------------------------------------------
    def save(self, path: str, data: np.ndarray | None = None) -> None:
        import soundfile as sf

        buf = self.last_recording if data is None else data
        if buf is None or len(buf) == 0:
            raise ValueError("저장할 녹음이 없습니다.")
        sf.write(path, buf, self.samplerate)
