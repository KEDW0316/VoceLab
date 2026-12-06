"""세션 저장소 + Api 임시 테이크·선택 저장·즐겨찾기 연동 테스트."""

import numpy as np

from vocelab.sessions import SessionStore
from vocelab.webapp import Api


def _payload(cpps=8.0, dur=1.2):
    return {
        "duration": dur,
        "waveform": [0.1, 0.2, 0.3],
        "metrics": [
            {"key": "cpps", "label": "CPPS", "value": cpps, "status": "good", "unit": "dB"},
            {"key": "hnr", "label": "HNR", "value": 22.0, "status": "good", "unit": "dB"},
        ],
    }


def test_save_and_list_with_favorite(tmp_path):
    store = SessionStore(tmp_path)
    audio = np.zeros((4410, 1), dtype="float32")
    rec = store.save(_payload(7.5), audio, 44100, label="warmup", favorite=True)
    assert rec["cpps"] == 7.5 and rec["cpps_status"] == "good"
    assert rec["favorite"] is True
    listed = store.list()
    assert len(listed) == 1 and listed[0]["id"] == rec["id"]
    assert listed[0]["label"] == "warmup"
    assert listed[0]["favorite"] is True


def test_get_and_audio_roundtrip(tmp_path):
    store = SessionStore(tmp_path)
    audio = (0.5 * np.sin(np.linspace(0, 50, 8000))).astype("float32")
    rec = store.save(_payload(), audio, 44100)
    doc = store.get(rec["id"])
    assert doc is not None and doc["payload"]["duration"] == 1.2
    loaded = store.audio(rec["id"])
    assert loaded is not None
    data, sr = loaded
    assert sr == 44100 and len(data) == 8000


def test_list_sorted_newest_first(tmp_path):
    store = SessionStore(tmp_path)
    ids = [store.save(_payload(), None, 44100)["id"] for _ in range(3)]
    listed = [r["id"] for r in store.list()]
    assert listed == sorted(ids, reverse=True)


def test_set_label_toggle_favorite_and_delete(tmp_path):
    store = SessionStore(tmp_path)
    rec = store.save(_payload(), None, 44100)
    assert rec["favorite"] is False
    assert store.set_label(rec["id"], "믹스보이스 G4") is True
    assert store.get(rec["id"])["record"]["label"] == "믹스보이스 G4"
    toggled = store.toggle_favorite(rec["id"])
    assert toggled is not None and toggled["favorite"] is True
    toggled2 = store.toggle_favorite(rec["id"])
    assert toggled2 is not None and toggled2["favorite"] is False
    assert store.delete(rec["id"]) is True
    assert store.get(rec["id"]) is None
    assert store.list() == []


def test_clear_unstarred_protects_favorites_and_labeled(tmp_path):
    store = SessionStore(tmp_path)
    r_untitled1 = store.save(_payload(), None, 44100, label="", favorite=False)
    r_untitled2 = store.save(_payload(), None, 44100, label="  ", favorite=False)
    r_named = store.save(_payload(), None, 44100, label="남길 메모", favorite=False)
    r_fav = store.save(_payload(), None, 44100, label="", favorite=True)

    removed = store.clear_unstarred(keep_labeled=True)
    assert removed == 2
    remaining = {r["id"] for r in store.list()}
    assert remaining == {r_named["id"], r_fav["id"]}
    assert r_untitled1["id"] not in remaining and r_untitled2["id"] not in remaining


def test_delete_sanitizes_path(tmp_path):
    store = SessionStore(tmp_path)
    assert store.delete("../../etc/passwd") is False
    assert store.delete("../../../") is False


def test_api_scratch_takes_do_not_clutter_disk_until_saved(tmp_path, monkeypatch):
    api = Api(store=SessionStore(tmp_path))
    dummy = (0.3 * np.sin(np.linspace(0, 40, 22050))).astype("float32").reshape(-1, 1)
    monkeypatch.setattr(api.engine, "stop_recording", lambda: dummy)

    # 녹음 정지 → 메모리 임시 테이크에만 쌓이고 디스크 보관함은 비어 있음
    quick = api.stop_recording()
    assert quick["scratch_id"] == "scratch-1"
    assert quick["session_id"] is None
    assert api.list_sessions() == []
    assert len(api.list_scratch()) == 1

    # 분석을 돌려도 기본적으로 디스크 자동저장 안 함
    analyzed = api.analyze_current()
    assert analyzed["session_id"] is None
    assert api.list_sessions() == []

    # 사용자가 명시적으로 보관함에 저장(이름 + 메모 + 즐겨찾기)할 때만 영속 저장됨
    saved = api.save_take(
        label="고음 브릿지 좋음", favorite=True, memo="연구개 살짝 들고 어/오 발음 유지"
    )
    assert saved is not None
    assert saved["label"] == "고음 브릿지 좋음" and saved["favorite"] is True
    assert saved["memo"] == "연구개 살짝 들고 어/오 발음 유지"
    sessions = api.list_sessions()
    assert len(sessions) == 1 and sessions[0]["id"] == saved["id"]

    # update_session_meta로 이름·메모 동시 수정 가능
    meta_updated = api.update_session_meta(saved["id"], "고음 브릿지 베스트", "호흡 압력 과하지 않게")
    assert meta_updated is not None
    assert meta_updated["label"] == "고음 브릿지 베스트"
    assert meta_updated["memo"] == "호흡 압력 과하지 않게"
