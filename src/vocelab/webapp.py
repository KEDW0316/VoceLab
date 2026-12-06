"""pywebview 백엔드 — 웹 프론트엔드(frontend/dist)에 Python API를 노출한다.

프론트엔드는 `window.pywebview.api.<method>()`로 아래 Api 메서드를 호출한다.
오디오·DSP·보관함 모듈은 UI 비의존으로 유지하며, 페이로드 변환 함수는 순수 함수로 분리해
하드웨어 없이 단위 테스트할 수 있게 한다.
"""

from __future__ import annotations

import os
import sys
from datetime import datetime
from pathlib import Path

import numpy as np

from vocelab.analysis import analyze
from vocelab.analysis.metrics import VoiceMetrics, to_mono_f64
from vocelab.analysis.rating import direction, rate
from vocelab.analysis.references import reference_for
from vocelab.audio import AudioEngine, input_devices, output_devices
from vocelab.crashlog import log_client_error, open_logs_folder, setup_crash_logging
from vocelab.dsp import (
    PRAAT_LOCK,
    detect_formants_live,
    representative_window,
    spectrum,
    time_stretch,
)
from vocelab.scales import SCALES, get_scale
from vocelab.sessions import SessionStore
from vocelab.synth import (
    build_tonic_sequence,
    freq_to_note,
    note_name_to_freq,
    solfege,
    synthesize,
    synthesize_step,
)

MAX_SCRATCH_TAKES = 6


# ---- 페이로드 변환 (순수, 테스트 가능) -------------------------------------


def metrics_payload(metrics: VoiceMetrics) -> list[dict]:
    out = []
    for m in metrics.metrics:
        ref = reference_for(m.key)
        status, note = rate(m.key, m.value)
        out.append(
            {
                "key": m.key,
                "label": m.label,
                "value": None if m.value is None else float(m.value),
                "display": m.display,
                "unit": m.unit,
                "description": m.description,
                "normal": m.normal,
                "category": m.category,
                "status": status,
                "note": note,
                "better": direction(m.key),
                "reference": (
                    None
                    if ref is None
                    else {
                        "title": ref.title,
                        "citation": ref.citation,
                        "url": ref.url,
                        "summary": ref.summary,
                    }
                ),
            }
        )
    return out


def waveform_payload(samples: np.ndarray, points: int = 600) -> list[float]:
    """모노 진폭 엔벨로프(0..1)를 points개로 다운샘플."""
    mono = to_mono_f64(samples)
    if mono.size == 0:
        return []
    peak = float(np.max(np.abs(mono))) or 1.0
    if mono.size <= points:
        return [round(abs(float(v)) / peak, 4) for v in mono]
    bucket = mono.size // points
    usable = bucket * points
    env = np.abs(mono[:usable]).reshape(points, bucket).max(axis=1) / peak
    return [round(float(v), 4) for v in env]


def peak_dbfs(samples: np.ndarray) -> float:
    mono = to_mono_f64(samples)
    if mono.size == 0:
        return -100.0
    peak = float(np.max(np.abs(mono)))
    if peak <= 1e-6:
        return -100.0
    return round(float(20.0 * np.log10(peak)), 1)


def analysis_payload(samples: np.ndarray, samplerate: int) -> dict:
    return {
        "duration": round(len(samples) / samplerate, 3) if len(samples) else 0.0,
        "waveform": waveform_payload(samples),
        "metrics": metrics_payload(analyze(samples, samplerate)),
    }


def scale_payload(scale, tonic: str) -> dict:
    max_off = max(scale.pattern) if scale.pattern else 0
    min_off = min(scale.pattern) if scale.pattern else 0
    return {
        "key": scale.key,
        "name": scale.name,
        "description": scale.description,
        "syllable": scale.syllable,
        "glide": scale.glide,
        "solfege": "글라이드 ↗↘" if scale.glide else solfege(scale.pattern),
        "max_offset": int(max_off),
        "min_offset": int(min_off),
    }


def device_payload(dev) -> dict:
    return {"index": dev.index, "label": dev.label}


def _scratch_summary(item: dict) -> dict:
    return {
        "id": item["id"],
        "num": item["num"],
        "created_at": item["created_at"],
        "duration": item["duration"],
        "peak_db": item["peak_db"],
        "saved_id": item["saved_id"],
    }


# ---- pywebview에 노출되는 API ----------------------------------------------


class Api:
    def __init__(self, store: SessionStore | None = None) -> None:
        self.engine = AudioEngine()
        self._output_index: int | None = None
        self.store = store or SessionStore()
        self._last_data: np.ndarray | None = None
        self._scratch: list[dict] = []
        self._scratch_seq: int = 0
        self._active_scratch_id: str | None = None

    # 장치
    def list_devices(self) -> dict:
        try:
            return {
                "inputs": [device_payload(d) for d in input_devices()],
                "outputs": [device_payload(d) for d in output_devices()],
            }
        except Exception:  # noqa: BLE001
            return {"inputs": [], "outputs": []}

    def set_output_device(self, index) -> None:
        self._output_index = None if index is None else int(index)

    # 볼륨 / 오디오 출력 설정
    def set_volume(
        self,
        playback: float = 1.0,
        guide: float | None = None,
        auto_level: bool | None = None,
    ) -> dict:
        self.engine.playback_gain = float(np.clip(float(playback), 0.0, 2.0))
        if guide is not None:
            self.engine.guide_gain = float(np.clip(float(guide), 0.0, 1.5))
        if auto_level is not None:
            self.engine.auto_level = bool(auto_level)
        return {
            "playback": self.engine.playback_gain,
            "guide": self.engine.guide_gain,
            "auto_level": self.engine.auto_level,
        }

    # 녹음 / 임시 테이크 (디스크 자동저장 X → 메모리에서만 깔끔하게 유지)
    def start_recording(self, input_index) -> None:
        device = None if input_index is None else int(input_index)
        self.engine.start_recording(device=device)

    def stop_recording(self) -> dict:
        """녹음을 멈추고 즉시 파형·길이를 반환하며 메모리 임시 테이크 목록에 추가한다."""
        data = self.engine.stop_recording()
        self._last_data = data
        sr = self.engine.samplerate
        dur = round(len(data) / sr, 3) if len(data) else 0.0
        wf = waveform_payload(data)
        pdb = peak_dbfs(data)

        scratch_id = None
        if len(data) > 0:
            self._scratch_seq += 1
            scratch_id = f"scratch-{self._scratch_seq}"
            entry = {
                "id": scratch_id,
                "num": self._scratch_seq,
                "created_at": datetime.now().strftime("%H:%M:%S"),
                "duration": dur,
                "peak_db": pdb,
                "waveform": wf,
                "data": data,
                "saved_id": None,
            }
            self._scratch.insert(0, entry)
            if len(self._scratch) > MAX_SCRATCH_TAKES:
                self._scratch = self._scratch[:MAX_SCRATCH_TAKES]
            self._active_scratch_id = scratch_id

        return {
            "duration": dur,
            "waveform": wf,
            "peak_db": pdb,
            "metrics": [],
            "session_id": None,
            "scratch_id": scratch_id,
        }

    def analyze_current(self, autosave: bool = False) -> dict:
        """현재 테이크의 음향 지표를 계산한다 (기본은 디스크 자동저장 안 함)."""
        data = self._last_data
        if data is None or len(data) == 0:
            return {"duration": 0.0, "waveform": [], "metrics": [], "session_id": None}
        sr = self.engine.samplerate
        seg = representative_window(to_mono_f64(data), sr)
        payload = {
            "duration": round(len(data) / sr, 3),
            "waveform": waveform_payload(data),
            "peak_db": peak_dbfs(data),
            "metrics": metrics_payload(analyze(seg, sr)),
            "session_id": None,
        }
        if autosave:
            try:
                rec = self.store.save(payload, data, sr)
                payload["session_id"] = rec["id"]
            except Exception:  # noqa: BLE001
                payload["session_id"] = None
        return payload

    # 임시 테이크 관리 (메모리)
    def list_scratch(self) -> list[dict]:
        return [_scratch_summary(item) for item in self._scratch]

    def load_scratch(self, scratch_id: str) -> dict | None:
        item = next((x for x in self._scratch if x["id"] == scratch_id), None)
        if item is None:
            return None
        self._last_data = item["data"]
        self.engine.last_recording = item["data"]
        self._active_scratch_id = scratch_id
        return {
            "duration": item["duration"],
            "waveform": item["waveform"],
            "peak_db": item["peak_db"],
            "metrics": [],
            "session_id": item["saved_id"],
            "scratch_id": item["id"],
        }

    def delete_scratch(self, scratch_id: str) -> bool:
        before = len(self._scratch)
        self._scratch = [x for x in self._scratch if x["id"] != scratch_id]
        if self._active_scratch_id == scratch_id:
            self._active_scratch_id = self._scratch[0]["id"] if self._scratch else None
        return len(self._scratch) < before

    # 선택 보관함 저장 & 관리 (디스크 영속)
    def save_take(
        self,
        label: str = "",
        favorite: bool = False,
        scratch_id: str | None = None,
        memo: str = "",
    ) -> dict | None:
        """사용자가 남기기로 선택한 테이크만 이름·메모·즐겨찾기와 함께 디스크 보관함에 저장한다."""
        target_scratch = None
        if scratch_id:
            target_scratch = next((x for x in self._scratch if x["id"] == scratch_id), None)
        elif self._active_scratch_id:
            target_scratch = next(
                (x for x in self._scratch if x["id"] == self._active_scratch_id), None
            )

        data = target_scratch["data"] if target_scratch is not None else self._last_data
        if data is None or len(data) == 0:
            return None

        # 이미 저장된 임시 테이크라면 중복 생성 대신 이름/메모/즐겨찾기만 갱신
        if target_scratch and target_scratch.get("saved_id"):
            existing_id = target_scratch["saved_id"]
            if self.store.get(existing_id) is not None:
                self.store.update_meta(
                    existing_id,
                    label=label if label.strip() else None,
                    memo=memo if memo.strip() else None,
                )
                if favorite:
                    self.store.set_favorite(existing_id, True)
                doc = self.store.get(existing_id)
                return self.store._summary(doc) if doc else None

        sr = self.engine.samplerate
        payload = {
            "duration": round(len(data) / sr, 3),
            "waveform": target_scratch["waveform"] if target_scratch else waveform_payload(data),
            "peak_db": target_scratch["peak_db"] if target_scratch else peak_dbfs(data),
            "metrics": [],
        }
        rec = self.store.save(
            payload,
            data,
            sr,
            label=label.strip(),
            favorite=bool(favorite),
            memo=memo.strip(),
        )
        if target_scratch is not None:
            target_scratch["saved_id"] = rec["id"]
        return rec

    def list_sessions(self) -> list[dict]:
        return self.store.list()

    def get_session(self, sid: str) -> dict | None:
        doc = self.store.get(sid)
        if not doc:
            return None
        loaded = self.store.audio(sid)
        if loaded is not None:
            data, _sr = loaded
            self._last_data = data
            self.engine.last_recording = data
            self._active_scratch_id = None
        payload = dict(doc["payload"])
        payload["session_id"] = sid
        return payload

    def delete_session(self, sid: str) -> bool:
        for item in self._scratch:
            if item.get("saved_id") == sid:
                item["saved_id"] = None
        return self.store.delete(sid)

    def label_session(self, sid: str, label: str) -> bool:
        return self.store.set_label(sid, label)

    def update_session_meta(self, sid: str, label: str, memo: str) -> dict | None:
        return self.store.update_meta(sid, label=label, memo=memo)

    def toggle_favorite(self, sid: str) -> dict | None:
        return self.store.toggle_favorite(sid)

    def clear_unstarred_sessions(self, keep_labeled: bool = True) -> int:
        removed = self.store.clear_unstarred(keep_labeled=bool(keep_labeled))
        remaining_ids = {s["id"] for s in self.store.list()}
        for item in self._scratch:
            if item.get("saved_id") and item["saved_id"] not in remaining_ids:
                item["saved_id"] = None
        return removed

    # 재생 (일반 / A–B 구간 / 음정 유지 배속 공통)
    def _play_buffer(
        self,
        buf: np.ndarray | None,
        loop: bool = False,
        start: float = 0.0,
        end: float | None = None,
        speed: float = 1.0,
    ) -> None:
        if buf is None or len(buf) == 0:
            return
        sr = self.engine.samplerate
        spd = float(np.clip(float(speed), 0.4, 2.0))
        s_frame = max(0, min(int(round(float(start) * sr)), len(buf) - 1))
        e_frame = (
            min(len(buf), int(round(float(end) * sr)))
            if end is not None and float(end) > float(start) + 0.03
            else None
        )

        if abs(spd - 1.0) >= 0.02:
            seg = buf[s_frame:e_frame] if e_frame is not None else buf[s_frame:]
            stretched = time_stretch(seg, spd, samplerate=sr)
            self.engine.play(
                data=stretched,
                device=self._output_index,
                loop=bool(loop),
                start_frame=0,
            )
        else:
            self.engine.play(
                data=buf,
                device=self._output_index,
                loop=bool(loop),
                start_frame=s_frame,
                end_frame=e_frame,
            )

    def play(
        self,
        loop: bool = False,
        start: float = 0.0,
        end: float | None = None,
        speed: float = 1.0,
    ) -> None:
        buf = self._last_data if self._last_data is not None else self.engine.last_recording
        self._play_buffer(buf, loop=loop, start=start, end=end, speed=speed)

    def play_scratch(
        self,
        scratch_id: str,
        loop: bool = False,
        start: float = 0.0,
        end: float | None = None,
        speed: float = 1.0,
    ) -> None:
        item = next((x for x in self._scratch if x["id"] == scratch_id), None)
        if item is None:
            return
        self._last_data = item["data"]
        self.engine.last_recording = item["data"]
        self._active_scratch_id = scratch_id
        self._play_buffer(item["data"], loop=loop, start=start, end=end, speed=speed)

    def play_session(
        self,
        sid: str,
        loop: bool = False,
        start: float = 0.0,
        end: float | None = None,
        speed: float = 1.0,
    ) -> None:
        loaded = self.store.audio(sid)
        if loaded is None:
            return
        data, _sr = loaded
        self._play_buffer(data, loop=loop, start=start, end=end, speed=speed)

    def stop_playback(self) -> None:
        self.engine.stop_playback()

    # 실시간 레벨 / 스펙트럼 / 음정
    def get_level(self) -> float:
        return float(self.engine.current_level)

    def get_meter(self) -> dict:
        return {
            "rms": float(self.engine.current_level),
            "peak": float(self.engine.current_peak),
            "playing": bool(self.engine.is_playing),
        }

    def get_spectrum(self) -> dict:
        """고해상도 실시간 RTA 스펙트럼."""
        freqs, db = spectrum(self.engine.recent_samples(), self.engine.samplerate)
        return {"freqs": freqs, "db": db}

    def get_formants(self, max_formant: float = 5000.0) -> dict:
        """실시간 포먼트(F1~F3), 성도 공명 포락선(LPC), 배음 동조 상태를 반환."""
        return detect_formants_live(
            self.engine.recent_samples(),
            self.engine.samplerate,
            max_formant=float(max_formant),
        )

    def get_live_frame(
        self, include_formants: bool = True, max_formant: float = 5000.0
    ) -> dict:
        """단일 직렬 IPC 폴링용 통합 실시간 프레임 (미터 + 스펙트럼 + 음정 + 포먼트).

        여러 setInterval이 동시에 pywebview WebView2 브리지를 호출해 발생하는 스레드 경합을
        원천 차단하기 위해 한 번의 호출로 모든 실시간 시각화 데이터를 묶어 반환한다.
        """
        samples = self.engine.recent_samples()
        sr = self.engine.samplerate
        freqs, db = spectrum(samples, sr)

        pitch_out: dict = {"hz": None}
        formant_out: dict | None = None

        if include_formants:
            formant_out = detect_formants_live(
                samples, sr, max_formant=float(max_formant)
            )
            f0 = formant_out.get("f0")
            if f0:
                name, octave, cents = freq_to_note(float(f0))
                pitch_out = {
                    "hz": round(float(f0), 1),
                    "note": name,
                    "octave": octave,
                    "cents": cents,
                }
        else:
            mono = to_mono_f64(samples)
            if mono.size >= int(sr * 0.06):
                tail = mono[-int(sr * 0.18) :]
                try:
                    import parselmouth

                    with PRAAT_LOCK:
                        snd = parselmouth.Sound(tail, sampling_frequency=sr)
                        p_obj = snd.to_pitch(0.01, 65.0, 1000.0)
                        pf = p_obj.selected_array["frequency"]
                        voiced = pf[pf > 0]
                        if voiced.size > 0:
                            hz = float(np.median(voiced))
                            name, octave, cents = freq_to_note(hz)
                            pitch_out = {
                                "hz": round(hz, 1),
                                "note": name,
                                "octave": octave,
                                "cents": cents,
                            }
                except Exception:  # noqa: BLE001
                    pass

        return {
            "rms": float(self.engine.current_level),
            "peak": float(self.engine.current_peak),
            "playing": bool(self.engine.is_playing),
            "freqs": freqs,
            "db": db,
            "pitch": pitch_out,
            "formant": formant_out,
        }

    def get_pitch(self) -> dict:
        """실시간 음정 — Praat(Parselmouth) 자기상관 피치로 F0 추정 후 노트/옥타브/센트."""
        mono = to_mono_f64(self.engine.recent_samples())
        sr = self.engine.samplerate
        if mono.size < int(sr * 0.06):
            return {"hz": None}
        # 최근 ~180ms만 분석해 반응 지연을 최소화하면서 저음 안정성 확보
        tail = mono[-int(sr * 0.18) :]
        try:
            import parselmouth

            with PRAAT_LOCK:
                snd = parselmouth.Sound(tail, sampling_frequency=sr)
                pitch = snd.to_pitch(0.01, 65.0, 1000.0)
                freqs = pitch.selected_array["frequency"]
                voiced = freqs[freqs > 0]
                if voiced.size == 0:
                    return {"hz": None}
                hz = float(np.median(voiced))
        except Exception:  # noqa: BLE001
            return {"hz": None}
        name, octave, cents = freq_to_note(hz)
        return {"hz": round(hz, 1), "note": name, "octave": octave, "cents": cents}

    def start_monitor(self, input_index=None) -> None:
        device = None if input_index is None else int(input_index)
        try:
            self.engine.start_monitor(device=device)
        except Exception:  # noqa: BLE001
            pass

    def stop_monitor(self) -> None:
        self.engine.stop_monitor()

    # 스케일
    def list_scales(self) -> list[dict]:
        return [scale_payload(s, "C4") for s in SCALES]

    def solfege_for(self, scale_key: str, tonic: str) -> str:
        s = get_scale(scale_key)
        if s is None:
            return ""
        return "글라이드 ↗↘" if s.glide else solfege(s.pattern)

    def play_guide_tone(self, scale_key: str, tonic: str, tempo: float = 1.0) -> float:
        s = get_scale(scale_key)
        if s is None:
            return 0.0
        buf = synthesize(s, note_name_to_freq(tonic), self.engine.samplerate, tempo=float(tempo))
        self.engine.play(
            data=buf, device=self._output_index, loop=False, is_guide=True
        )
        return round(len(buf) / self.engine.samplerate, 3)

    # 클라이언트 에러 로그 & 로그 폴더 열기
    def log_error(self, message: str) -> None:
        log_client_error(str(message))

    def open_logs_dir(self) -> str:
        return open_logs_folder()

    def play_scale_step(
        self,
        scale_key: str,
        tonic: str,
        tempo: float = 1.0,
        cue: bool = True,
    ) -> dict:
        """연속 스케일 연습의 1단계(예비 화음 큐 + 본 스케일)를 재생하고 소요 시간을 반환."""
        s = get_scale(scale_key)
        if s is None:
            return {"duration": 0.0, "cue_sec": 0.0}
        buf, cue_sec = synthesize_step(
            s,
            note_name_to_freq(tonic),
            samplerate=self.engine.samplerate,
            tempo=float(tempo),
            cue=bool(cue),
        )
        self.engine.play(
            data=buf, device=self._output_index, loop=False, is_guide=True
        )
        return {
            "duration": round(len(buf) / self.engine.samplerate, 3),
            "cue_sec": round(cue_sec, 3),
        }

    def build_scale_sequence(
        self, start_tonic: str, end_tonic: str, round_trip: bool = True
    ) -> list[str]:
        return build_tonic_sequence(start_tonic, end_tonic, round_trip=bool(round_trip))


def _dist_index() -> Path:
    if getattr(sys, "frozen", False):
        base = Path(getattr(sys, "_MEIPASS", Path(sys.executable).parent))
        return base / "frontend" / "dist" / "index.html"
    return Path(__file__).resolve().parents[2] / "frontend" / "dist" / "index.html"


def _runtime_dir() -> Path:
    if getattr(sys, "frozen", False):
        return Path(getattr(sys, "_MEIPASS", Path(sys.executable).parent))
    return Path(__file__).resolve().parents[2] / "packaging"


def _window_icon() -> str | None:
    if sys.platform != "win32":
        return None
    ico = _runtime_dir() / "icon.ico"
    return str(ico) if ico.exists() else None


def main() -> int:
    setup_crash_logging()
    import webview

    index = _dist_index()
    if not index.exists():
        print(
            "프론트엔드 빌드가 없습니다. 먼저 빌드하세요:\n"
            "  cd frontend && npm install && npm run build"
        )
        return 1

    if sys.platform == "win32":
        try:
            import ctypes

            ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID("com.vocelab.app")
        except Exception:  # noqa: BLE001
            pass

    api = Api()
    webview.create_window(
        "VoceLab", url=index.as_uri(), js_api=api, width=1320, height=900, min_size=(1020, 720)
    )
    debug = os.environ.get("VOCELAB_DEBUG") in ("1", "true", "True")

    kwargs = {"debug": debug}
    icon = _window_icon()
    if icon:
        kwargs["icon"] = icon
    try:
        webview.start(**kwargs)
    except TypeError:
        webview.start(debug=debug)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
