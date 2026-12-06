"""애플리케이션 로깅 및 크래시 리포트 수집 (~/.vocelab/logs/).

GUI 빌드(console=False) 환경에서도 아래 3계층의 오류를 모두 디스크에 남긴다:
1. Python 메인/스레드 미처리 예외 (sys.excepthook, threading.excepthook) → vocelab.log
2. 프론트엔드 JS 런타임 에러 / 미처리 Promise 거부 → vocelab.log
3. PortAudio / Praat / WebView2 등 C/C++ 네이티브 치명적 예외 (faulthandler) → native_crash.log
"""

from __future__ import annotations

import faulthandler
import logging
from logging.handlers import RotatingFileHandler
import os
from pathlib import Path
import subprocess
import sys
import threading

_INITIALIZED = False
_NATIVE_LOG_HANDLE = None


def default_log_dir() -> Path:
    return Path.home() / ".vocelab" / "logs"


class _StreamToLogger:
    """console=False(PyInstaller GUI)에서 sys.stdout/stderr가 None일 때 안전하게 로그로 전달."""

    def __init__(self, logger: logging.Logger, level: int) -> None:
        self._logger = logger
        self._level = level

    def write(self, buf: str) -> int:
        if not buf:
            return 0
        for line in buf.rstrip().splitlines():
            stripped = line.strip()
            if stripped:
                self._logger.log(self._level, stripped)
        return len(buf)

    def flush(self) -> None:
        pass


def setup_crash_logging(log_dir: Path | None = None) -> Path:
    """로테이팅 로그 파일과 예외/크래시 훅을 초기화하고 로그 디렉터리를 반환한다."""
    global _INITIALIZED, _NATIVE_LOG_HANDLE  # noqa: PLW0603

    target_dir = Path(log_dir) if log_dir else default_log_dir()
    target_dir.mkdir(parents=True, exist_ok=True)

    if _INITIALIZED and log_dir is None:
        return target_dir

    logger = logging.getLogger("vocelab")
    logger.setLevel(logging.INFO)

    log_file = target_dir / "vocelab.log"
    if not any(
        isinstance(h, RotatingFileHandler) and Path(h.baseFilename) == log_file
        for h in logger.handlers
    ):
        handler = RotatingFileHandler(
            log_file, maxBytes=1_000_000, backupCount=3, encoding="utf-8"
        )
        handler.setFormatter(
            logging.Formatter("%(asctime)s [%(levelname)s] %(message)s")
        )
        logger.addHandler(handler)

    if log_dir is None and not _INITIALIZED:
        # 1. GUI(console=False)에서 stdout/stderr가 None이면 서드파티 출력 시 크래시 방지 겸 리다이렉트
        if sys.stdout is None:
            sys.stdout = _StreamToLogger(logger, logging.INFO)  # type: ignore[assignment]
        if sys.stderr is None:
            sys.stderr = _StreamToLogger(logger, logging.ERROR)  # type: ignore[assignment]

        # 2. 메인 스레드 미처리 예외 기록
        orig_excepthook = sys.excepthook

        def _handle_uncaught(exc_type, exc_value, exc_tb):
            logger.critical(
                "Uncaught exception", exc_info=(exc_type, exc_value, exc_tb)
            )
            if orig_excepthook is not None and sys.__stderr__ is not None:
                orig_excepthook(exc_type, exc_value, exc_tb)

        sys.excepthook = _handle_uncaught

        # 3. 백그라운드 스레드(pywebview API 워커 등) 미처리 예외 기록
        def _handle_thread_uncaught(args: threading.ExceptHookArgs):
            logger.error(
                "Uncaught thread exception in %s",
                getattr(args.thread, "name", "unknown"),
                exc_info=(args.exc_type, args.exc_value, args.exc_traceback),
            )

        threading.excepthook = _handle_thread_uncaught

        # 4. 네이티브(C/C++) 세그폴트·치명적 예외 덤프 (native_crash.log, 최대 512KB 유지 시 초기화)
        try:
            native_path = target_dir / "native_crash.log"
            if native_path.exists() and native_path.stat().st_size > 512_000:
                native_path.write_text("", encoding="utf-8")
            _NATIVE_LOG_HANDLE = open(native_path, "a", encoding="utf-8")  # noqa: SIM115
            faulthandler.enable(file=_NATIVE_LOG_HANDLE, all_threads=True)
        except Exception:  # noqa: BLE001
            pass

        logger.info(
            "VoceLab started (frozen=%s, python=%s, platform=%s)",
            getattr(sys, "frozen", False),
            sys.version.split()[0],
            sys.platform,
        )
        _INITIALIZED = True

    return target_dir


def log_client_error(message: str) -> None:
    logging.getLogger("vocelab").error("[Frontend JS] %s", message)


def open_logs_folder(log_dir: Path | None = None) -> str:
    target = setup_crash_logging(log_dir)
    path_str = str(target)
    try:
        if sys.platform == "win32":
            os.startfile(path_str)  # type: ignore[attr-defined]
        elif sys.platform == "darwin":
            subprocess.Popen(["open", path_str])  # noqa: S603
        else:
            subprocess.Popen(["xdg-open", path_str])  # noqa: S603
    except Exception:  # noqa: BLE001
        pass
    return path_str
