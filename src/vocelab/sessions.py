"""보관함 테이크(선택 저장된 녹음) 영속 저장소.

연습 중 흘려보내는 임시 녹음과 분리하여, 사용자가 직접 남기기로 선택한 테이크만
디스크(~/.vocelab/sessions)에 이름(label)·즐겨찾기(favorite)와 함께 보관한다.
"""

from __future__ import annotations

import json
import uuid
from datetime import datetime
from pathlib import Path

import numpy as np


def default_root() -> Path:
    return Path.home() / ".vocelab" / "sessions"


class SessionStore:
    def __init__(self, root: Path | None = None) -> None:
        self.root = Path(root) if root else default_root()
        self.root.mkdir(parents=True, exist_ok=True)

    # ---- 저장 ---------------------------------------------------------------
    def save(
        self,
        payload: dict,
        audio: np.ndarray | None,
        samplerate: int,
        label: str = "",
        favorite: bool = False,
        memo: str = "",
    ) -> dict:
        """오디오 + 페이로드를 보관함 레코드로 저장하고 요약을 반환."""
        created = datetime.now()
        sid = created.strftime("%Y%m%d-%H%M%S-") + uuid.uuid4().hex[:4]

        if audio is not None and len(audio):
            from scipy.io import wavfile

            mono = audio[:, 0] if getattr(audio, "ndim", 1) == 2 else audio
            wavfile.write(self.root / f"{sid}.wav", samplerate, np.asarray(mono, dtype="float32"))

        record = {
            "id": sid,
            "created_at": created.isoformat(timespec="seconds"),
            "label": label.strip(),
            "memo": memo.strip(),
            "favorite": bool(favorite),
            "samplerate": samplerate,
            "duration": payload.get("duration", 0.0),
        }
        doc = {"record": record, "payload": payload}
        (self.root / f"{sid}.json").write_text(
            json.dumps(doc, ensure_ascii=False), encoding="utf-8"
        )
        return self._summary(doc)

    # ---- 조회 ---------------------------------------------------------------
    def list(self) -> list[dict]:
        """보관함 요약 목록(최신순)."""
        out = []
        for f in self.root.glob("*.json"):
            try:
                doc = json.loads(f.read_text(encoding="utf-8"))
                out.append(self._summary(doc))
            except (json.JSONDecodeError, KeyError, OSError):
                continue
        out.sort(key=lambda r: r["id"], reverse=True)
        return out

    def get(self, sid: str) -> dict | None:
        """전체 문서 {record, payload}. 없으면 None."""
        f = self.root / f"{self._safe(sid)}.json"
        if not f.exists():
            return None
        return json.loads(f.read_text(encoding="utf-8"))

    def audio(self, sid: str) -> tuple[np.ndarray, int] | None:
        """저장된 오디오를 (data, samplerate)로 로드. 없으면 None."""
        f = self.root / f"{self._safe(sid)}.wav"
        if not f.exists():
            return None
        from scipy.io import wavfile

        sr, data = wavfile.read(f)
        if data.dtype.kind == "i":
            data = data.astype("float32") / np.iinfo(data.dtype).max
        return np.asarray(data, dtype="float32"), int(sr)

    def set_label(self, sid: str, label: str) -> bool:
        return self.update_meta(sid, label=label) is not None

    def update_meta(
        self, sid: str, label: str | None = None, memo: str | None = None
    ) -> dict | None:
        doc = self.get(sid)
        if doc is None:
            return None
        if label is not None:
            doc["record"]["label"] = label.strip()
        if memo is not None:
            doc["record"]["memo"] = memo.strip()
        (self.root / f"{self._safe(sid)}.json").write_text(
            json.dumps(doc, ensure_ascii=False), encoding="utf-8"
        )
        return self._summary(doc)

    def set_favorite(self, sid: str, favorite: bool) -> bool:
        doc = self.get(sid)
        if doc is None:
            return False
        doc["record"]["favorite"] = bool(favorite)
        (self.root / f"{self._safe(sid)}.json").write_text(
            json.dumps(doc, ensure_ascii=False), encoding="utf-8"
        )
        return True

    def toggle_favorite(self, sid: str) -> dict | None:
        doc = self.get(sid)
        if doc is None:
            return None
        doc["record"]["favorite"] = not bool(doc["record"].get("favorite", False))
        (self.root / f"{self._safe(sid)}.json").write_text(
            json.dumps(doc, ensure_ascii=False), encoding="utf-8"
        )
        return self._summary(doc)

    def delete(self, sid: str) -> bool:
        safe = self._safe(sid)
        if not safe:
            return False
        removed = False
        for ext in (".json", ".wav"):
            p = self.root / f"{safe}{ext}"
            if p.exists():
                p.unlink()
                removed = True
        return removed

    def clear_unstarred(self, keep_labeled: bool = True) -> int:
        """즐겨찾기(★)되지 않은 기록을 일괄 정리한다.

        keep_labeled=True(기본)면 사용자가 직접 이름을 적은 기록도 보호하고,
        이름 없는 무제 자동저장 흔적만 깔끔하게 지운다.
        """
        removed = 0
        for item in self.list():
            if item.get("favorite"):
                continue
            if keep_labeled and (
                item.get("label", "").strip() or item.get("memo", "").strip()
            ):
                continue
            if self.delete(item["id"]):
                removed += 1
        return removed

    # ---- 내부 ---------------------------------------------------------------
    @staticmethod
    def _safe(sid: str) -> str:
        return "".join(c for c in sid if c.isalnum() or c in "-_")

    @staticmethod
    def _summary(doc: dict) -> dict:
        rec = dict(doc["record"])
        rec["label"] = rec.get("label", "")
        rec["memo"] = rec.get("memo", "")
        rec["favorite"] = bool(rec.get("favorite", False))
        metrics = doc.get("payload", {}).get("metrics", [])
        cpps = next((m for m in metrics if m["key"] == "cpps"), None)
        rec["cpps"] = cpps["value"] if cpps else None
        rec["cpps_status"] = cpps["status"] if cpps else "info"
        return rec
