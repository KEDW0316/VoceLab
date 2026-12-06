import { useCallback, useEffect, useRef, useState } from "react";
import { AudioLines, Bookmark, Check, Pencil, Star, StickyNote, X } from "lucide-react";
import type { AnalysisResult, FormantFrame, PitchState, ScratchTake, SessionSummary } from "@/lib/types";
import { api, whenBackendReady } from "@/lib/api";
import { mockAnalysis } from "@/lib/mock";
import { loadPref, savePref } from "@/lib/storage";
import { useI18n } from "@/lib/i18n";
import { useDevices } from "@/lib/useDevices";
import { Header } from "@/components/Header";
import { StatusBar } from "@/components/StatusBar";
import { Settings } from "@/components/Settings";
import { Welcome } from "@/components/Welcome";
import { Waveform } from "@/components/Waveform";
import { SpectrumPanel } from "@/components/SpectrumPanel";
import { ScalePractice } from "@/components/ScalePractice";
import { SessionBar } from "@/components/SessionBar";
import { Transport } from "@/components/Transport";
import { PitchView } from "@/components/PitchView";

type Status = { key: string; vars?: Record<string, string | number> };

export default function App() {
  const { t, onboarded, completeOnboarding } = useI18n();
  const devices = useDevices();

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [recording, setRecording] = useState(false);
  const [autoPlay, setAutoPlay] = useState(() => loadPref("autoPlay") !== "0");
  const [loop, setLoop] = useState(() => loadPref("feedback") === "1");
  const [volume, setVolume] = useState(() => {
    const raw = loadPref("volume");
    if (raw === null || raw === "") return 100;
    const v = Number(raw);
    return Number.isFinite(v) && v >= 0 && v <= 200 ? v : 100;
  });
  const [muted, setMuted] = useState(false);
  const [guideVolume, setGuideVolume] = useState(() => {
    const raw = loadPref("guideVolume");
    if (raw === null || raw === "") return 45;
    const v = Number(raw);
    return Number.isFinite(v) && v >= 0 && v <= 120 ? v : 45;
  });
  const [autoLevel, setAutoLevel] = useState(() => loadPref("autoLevel") === "1");
  const [speed, setSpeed] = useState<number>(1);

  const [rms, setRms] = useState(0);
  const [peak, setPeak] = useState(0);
  const [spec, setSpec] = useState<{ freqs: number[]; db: number[] }>({ freqs: [], db: [] });
  const [pitch, setPitch] = useState<PitchState>({ hz: null });
  const [formant, setFormant] = useState<FormantFrame | null>(null);
  const [showFormants, setShowFormants] = useState(() => loadPref("spec.formants") !== "0");
  const [tractCeiling, setTractCeiling] = useState<5000 | 5500>(() =>
    loadPref("spec.tract") === "5500" ? 5500 : 5000
  );
  const [specFrozen, setSpecFrozen] = useState(false);

  const [elapsed, setElapsed] = useState(0);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [status, setStatus] = useState<Status>({ key: "st.idle" });

  const [scratchTakes, setScratchTakes] = useState<ScratchTake[]>([]);
  const [activeScratchId, setActiveScratchId] = useState<string | null>(null);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null);
  const [saveNameDraft, setSaveNameDraft] = useState("");
  const [saveMemoDraft, setSaveMemoDraft] = useState("");
  const [editingSavedTop, setEditingSavedTop] = useState(false);

  const [playing, setPlaying] = useState(false);
  const [playhead, setPlayhead] = useState(0);
  const [regionEnd, setRegionEnd] = useState<number | null>(null);

  const elapsedTimer = useRef<number | null>(null);
  const playTimer = useRef<number | null>(null);

  const refreshLists = useCallback(async () => {
    const [sc, ss] = await Promise.all([api.list_scratch(), api.list_sessions()]);
    setScratchTakes(sc);
    setSessions(ss);
  }, []);

  // 볼륨 / 자동 음량 보정 동기화 & 저장
  useEffect(() => {
    savePref("autoPlay", autoPlay ? "1" : "0");
  }, [autoPlay]);

  useEffect(() => {
    savePref("feedback", loop ? "1" : "0");
  }, [loop]);

  useEffect(() => {
    savePref("volume", String(volume));
    savePref("guideVolume", String(guideVolume));
    savePref("autoLevel", autoLevel ? "1" : "0");
    whenBackendReady().then(() => {
      api.set_volume((muted ? 0 : volume) / 100, guideVolume / 100, autoLevel);
    });
  }, [volume, muted, guideVolume, autoLevel]);

  useEffect(() => {
    savePref("spec.formants", showFormants ? "1" : "0");
  }, [showFormants]);

  useEffect(() => {
    savePref("spec.tract", String(tractCeiling));
  }, [tractCeiling]);

  // 단일 직렬(await 완료 후 다음 예약) 실시간 프레임 폴러 — WebView2 다중 동시 IPC 충돌 방지
  const liveOptsRef = useRef({ showFormants, tractCeiling, specFrozen });
  liveOptsRef.current = { showFormants, tractCeiling, specFrozen };

  useEffect(() => {
    let cancelled = false;
    let timer: number | null = null;

    const loopPoll = async () => {
      await whenBackendReady();
      while (!cancelled) {
        try {
          const { showFormants: sf, tractCeiling: tc, specFrozen: frz } = liveOptsRef.current;
          const frame = await api.get_live_frame(sf && !frz, tc);
          if (cancelled) break;
          setRms(frame.rms);
          setPeak(frame.peak);
          setPitch(frame.pitch);
          if (!frz) {
            if (frame.freqs.length > 1) {
              setSpec({ freqs: frame.freqs, db: frame.db });
            }
            if (sf) setFormant(frame.formant);
          }
        } catch {
          /* ignore transient IPC error */
        }
        await new Promise<void>((res) => {
          timer = window.setTimeout(res, 60);
        });
      }
    };

    loopPoll();
    return () => {
      cancelled = true;
      if (timer != null) window.clearTimeout(timer);
    };
  }, []);

  // 초기 로드
  useEffect(() => {
    whenBackendReady().then((real) => {
      api.set_volume((muted ? 0 : volume) / 100, guideVolume / 100, autoLevel);
      refreshLists();
      if (real) {
        setStatus({ key: "st.ready" });
        return;
      }
      const seed = (window as unknown as { __VOCELAB_SEED__?: AnalysisResult }).__VOCELAB_SEED__;
      setResult(seed ?? mockAnalysis);
      setActiveScratchId("scratch-2");
      setStatus(seed ? { key: "st.seed", vars: { s: seed.duration.toFixed(1) } } : { key: "st.demo" });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshLists]);

  const stopPlay = useCallback(() => {
    api.stop_playback();
    setPlaying(false);
    if (playTimer.current) {
      window.clearTimeout(playTimer.current);
      playTimer.current = null;
    }
  }, []);

  const schedulePlayEnd = useCallback(
    (startSec: number, endSec: number | null, totalDur: number, isLoop: boolean, spd: number) => {
      if (playTimer.current) {
        window.clearTimeout(playTimer.current);
        playTimer.current = null;
      }
      const bound = endSec != null && endSec > startSec + 0.05 ? endSec : totalDur;
      const playDur = Math.max(0, (bound - startSec) / spd);
      if (!isLoop && playDur > 0) {
        playTimer.current = window.setTimeout(() => setPlaying(false), playDur * 1000 + 140);
      }
    },
    []
  );

  const playCurrent = useCallback(
    (
      startSec: number,
      endSec: number | null = regionEnd,
      overrideLoop: boolean = loop,
      overrideSpeed: number = speed,
      targetDuration?: number,
      targetSessionId?: string | null,
      targetScratchId?: string | null
    ) => {
      const dur = targetDuration ?? result?.duration ?? 0;
      if (dur <= 0) return;
      const sid = targetSessionId !== undefined ? targetSessionId : currentSessionId;
      const scid = targetScratchId !== undefined ? targetScratchId : activeScratchId;

      setPlayhead(startSec);
      if (sid) {
        api.play_session(sid, overrideLoop, startSec, endSec, overrideSpeed);
      } else if (scid) {
        api.play_scratch(scid, overrideLoop, startSec, endSec, overrideSpeed);
      } else {
        api.play(overrideLoop, startSec, endSec, overrideSpeed);
      }
      setPlaying(true);
      schedulePlayEnd(startSec, endSec, dur, overrideLoop, overrideSpeed);
    },
    [result, regionEnd, loop, speed, currentSessionId, activeScratchId, schedulePlayEnd]
  );

  // 반복재생 또는 배속을 재생 도중에 바꾸면 즉시 새 설정으로 이어서 재생
  const handleLoopChange = (nextLoop: boolean) => {
    setLoop(nextLoop);
    if (playing && result) {
      playCurrent(playhead, regionEnd, nextLoop, speed);
    }
  };

  const handleSpeedChange = (nextSpeed: number) => {
    setSpeed(nextSpeed);
    if (playing && result) {
      playCurrent(playhead, regionEnd, loop, nextSpeed);
    }
  };

  const onRecordToggle = useCallback(async () => {
    if (!recording) {
      if (playing) stopPlay();
      setPlayhead(0);
      setRegionEnd(null);
      await api.start_recording(devices.inputIdx);
      setRecording(true);
      setStatus({ key: "st.recording" });
      const t0 = Date.now();
      setElapsed(0);
      elapsedTimer.current = window.setInterval(() => setElapsed((Date.now() - t0) / 1000), 100);
    } else {
      if (elapsedTimer.current) {
        window.clearInterval(elapsedTimer.current);
        elapsedTimer.current = null;
      }
      setRecording(false);
      const quick = await api.stop_recording();
      setResult(quick);
      setCurrentSessionId(null);
      setActiveScratchId(quick.scratch_id ?? null);
      setSaveNameDraft("");
      setSaveMemoDraft("");
      setEditingSavedTop(false);
      setPlayhead(0);
      setRegionEnd(null);
      refreshLists();

      if (quick.duration > 0 && (autoPlay || loop)) {
        api.play(loop, 0, null, speed);
        setPlaying(true);
        schedulePlayEnd(0, null, quick.duration, loop, speed);
        setStatus({ key: "st.recordedPlay", vars: { s: quick.duration.toFixed(1) } });
      } else {
        setPlaying(false);
        setStatus({ key: "st.recordedIdle", vars: { s: quick.duration.toFixed(1) } });
      }
    }
  }, [recording, playing, devices.inputIdx, autoPlay, loop, speed, stopPlay, refreshLists, schedulePlayEnd]);

  // 파형 클릭 시킹 & 드래그 구간 선택
  const handleWaveformSeek = (sec: number) => {
    setRegionEnd(null);
    playCurrent(sec, null, loop, speed);
  };

  const handleWaveformRegion = (s0: number, s1: number | null) => {
    setPlayhead(s0);
    setRegionEnd(s1);
    // 구간을 드래그하면 자동으로 구간 반복 재생 시작
    if (s1 != null) {
      if (!loop) setLoop(true);
      playCurrent(s0, s1, true, speed);
    }
  };

  const clearRegion = () => {
    setRegionEnd(null);
    setPlayhead(0);
    if (playing) playCurrent(0, null, loop, speed);
  };

  // 임시 테이크 선택 & 즉시 재생 비교
  const selectScratch = async (scratchId: string) => {
    stopPlay();
    const res = await api.load_scratch(scratchId);
    if (!res) return;
    setResult(res);
    setActiveScratchId(scratchId);
    setCurrentSessionId(res.session_id ?? null);
    setSaveNameDraft("");
    setSaveMemoDraft("");
    setEditingSavedTop(false);
    setPlayhead(0);
    setRegionEnd(null);
    playCurrent(0, null, loop, speed, res.duration, res.session_id ?? null, scratchId);
  };

  // 현재 또는 지정 임시 테이크를 보관함에 저장 (이름 + 메모 동시 지원)
  const saveTakeToLibrary = async (favorite: boolean, scratchId?: string) => {
    const targetScratch = scratchId ?? activeScratchId;
    const label = scratchId ? "" : saveNameDraft.trim();
    const memo = scratchId ? "" : saveMemoDraft.trim();
    const saved = await api.save_take(label, favorite, targetScratch, memo);
    if (saved) {
      if (!scratchId || scratchId === activeScratchId) {
        setCurrentSessionId(saved.id);
        setSaveNameDraft("");
        setSaveMemoDraft("");
        setEditingSavedTop(false);
      }
      await refreshLists();
      setStatus({ key: "st.saved" });
    }
  };

  // 보관함 핸들러
  const loadSession = async (id: string) => {
    const res = await api.get_session(id);
    if (res) {
      stopPlay();
      setResult(res);
      setCurrentSessionId(id);
      setActiveScratchId(null);
      setEditingSavedTop(false);
      setPlayhead(0);
      setRegionEnd(null);
      setStatus({ key: "st.loaded" });
    }
  };

  const playSession = async (id: string) => {
    const res = await api.get_session(id);
    if (!res) return;
    setResult(res);
    setCurrentSessionId(id);
    setActiveScratchId(null);
    setEditingSavedTop(false);
    setPlayhead(0);
    setRegionEnd(null);
    playCurrent(0, null, loop, speed, res.duration, id, null);
  };

  const deleteSession = async (id: string) => {
    if (currentSessionId === id) {
      stopPlay();
      setCurrentSessionId(null);
      setEditingSavedTop(false);
    }
    await api.delete_session(id);
    refreshLists();
  };

  const updateSessionMeta = async (id: string, label: string, memo: string) => {
    await api.update_session_meta(id, label, memo);
    setEditingSavedTop(false);
    refreshLists();
  };

  const toggleFavorite = async (id: string) => {
    await api.toggle_favorite(id);
    refreshLists();
  };

  const clearUntitled = async () => {
    const n = await api.clear_unstarred_sessions(true);
    if (currentSessionId) {
      const stillExists = (await api.list_sessions()).some((s) => s.id === currentSessionId);
      if (!stillExists) setCurrentSessionId(null);
    }
    await refreshLists();
    setStatus({ key: "st.cleaned", vars: { n } });
  };

  // 전역 키보드 단축키 (Space: 녹음/정지, Enter: 재생/정지, L: 반복 토글, Esc: 정지)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      if (e.code === "Space") {
        e.preventDefault();
        onRecordToggle();
      } else if (e.code === "Enter" && result && !recording) {
        e.preventDefault();
        if (playing) stopPlay();
        else playCurrent(playhead);
      } else if (e.code === "KeyL" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        handleLoopChange(!loop);
      } else if (e.code === "Escape") {
        if (playing) stopPlay();
        else if (regionEnd != null) setRegionEnd(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const activeSavedSession = currentSessionId
    ? sessions.find((s) => s.id === currentSessionId) ?? null
    : null;
  const activeScratch = activeScratchId
    ? scratchTakes.find((s) => s.id === activeScratchId) ?? null
    : null;

  return (
    <div className="flex h-screen flex-col">
      <Header onOpenSettings={() => setSettingsOpen(true)} />

      {/* 2단 스튜디오 레이아웃: 좌(파형·프로 스펙트럼·음정 튜너) / 우(트랜스포트·스케일·테이크 보관함) */}
      <main className="vl-enter grid min-h-0 flex-1 grid-cols-[1fr_minmax(340px,390px)] gap-2.5 p-3">
        {/* 좌측 — 파형(구간반복 + 빠른 보관) · 프로 RTA 스펙트럼 · 실시간 음정 */}
        <div className="flex min-h-0 flex-col gap-2.5">
          {/* 파형 & 빠른 보관 헤더 */}
          <div className="vl-card flex h-[146px] shrink-0 flex-col overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-3 py-1.5">
              <div className="flex items-center gap-2">
                <span className="vl-head">
                  <AudioLines className="h-3.5 w-3.5 text-primary" />
                  {t("panel.waveform")}
                </span>

                {activeScratch && !activeSavedSession && (
                  <span className="rounded bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                    {t("waveform.scratchBadge", { n: activeScratch.num })}
                  </span>
                )}

                {result && result.duration > 0 && (
                  <span className="num text-[11px] text-muted-foreground">
                    {result.duration.toFixed(1)}s
                    {result.peak_db != null && result.peak_db > -99
                      ? ` · ${result.peak_db.toFixed(1)} dB`
                      : ""}
                  </span>
                )}

                {regionEnd != null && (
                  <button
                    onClick={clearRegion}
                    className="num flex items-center gap-1 rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-medium text-primary hover:bg-primary/25"
                  >
                    A–B {playhead.toFixed(1)}s–{regionEnd.toFixed(1)}s
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>

              {/* 우측: 현재 테이크 즉시 이름 + 간단 메모 지정 & 보관 / 수정 */}
              {result && result.duration > 0 && (
                activeSavedSession && !editingSavedTop ? (
                  <div className="flex min-w-0 max-w-[65%] items-center gap-1.5 text-xs">
                    <button
                      onClick={() => {
                        setSaveNameDraft(activeSavedSession.label || "");
                        setSaveMemoDraft(activeSavedSession.memo || "");
                        setEditingSavedTop(true);
                      }}
                      title={t("waveform.editMeta")}
                      className="flex min-w-0 items-center gap-1.5 rounded px-1.5 py-0.5 text-left hover:bg-secondary/70"
                    >
                      <Check className="h-3.5 w-3.5 shrink-0 text-primary" />
                      <span className="truncate text-[11px] font-medium text-primary">
                        {activeSavedSession.label || t("waveform.saved")}
                      </span>
                      {activeSavedSession.memo && (
                        <span className="flex min-w-0 items-center gap-1 truncate text-[11px] text-muted-foreground">
                          <StickyNote className="h-3 w-3 shrink-0" />
                          <span className="truncate">{activeSavedSession.memo}</span>
                        </span>
                      )}
                      <Pencil className="h-3 w-3 shrink-0 text-muted-foreground/70" />
                    </button>
                    <button
                      onClick={() => toggleFavorite(activeSavedSession.id)}
                      title={t("library.favToggle")}
                      className="shrink-0 rounded p-1 hover:bg-secondary"
                    >
                      <Star
                        className={`h-3.5 w-3.5 ${
                          activeSavedSession.favorite
                            ? "fill-amber-400 text-amber-400"
                            : "text-muted-foreground hover:text-amber-400"
                        }`}
                      />
                    </button>
                  </div>
                ) : activeSavedSession && editingSavedTop ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <input
                      value={saveNameDraft}
                      onChange={(e) => setSaveNameDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") updateSessionMeta(activeSavedSession.id, saveNameDraft, saveMemoDraft);
                        else if (e.key === "Escape") setEditingSavedTop(false);
                      }}
                      placeholder={t("waveform.namePlaceholder")}
                      className="w-32 rounded-md border border-primary/50 bg-background/80 px-2 py-0.5 text-[11px] text-foreground focus:outline-none"
                    />
                    <input
                      value={saveMemoDraft}
                      onChange={(e) => setSaveMemoDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") updateSessionMeta(activeSavedSession.id, saveNameDraft, saveMemoDraft);
                        else if (e.key === "Escape") setEditingSavedTop(false);
                      }}
                      placeholder={t("waveform.memoPlaceholder")}
                      className="w-52 rounded-md border border-border bg-background/80 px-2 py-0.5 text-[11px] text-foreground focus:border-primary/60 focus:outline-none"
                    />
                    <button
                      onClick={() => updateSessionMeta(activeSavedSession.id, saveNameDraft, saveMemoDraft)}
                      className="flex items-center gap-1 rounded-md bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground hover:opacity-90"
                    >
                      <Check className="h-3 w-3" />
                      {t("library.saveEdit")}
                    </button>
                    <button
                      onClick={() => setEditingSavedTop(false)}
                      className="rounded p-0.5 text-muted-foreground hover:text-foreground"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <input
                      value={saveNameDraft}
                      onChange={(e) => setSaveNameDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") saveTakeToLibrary(false);
                      }}
                      placeholder={t("waveform.namePlaceholder")}
                      className="w-32 rounded-md border border-border bg-background/70 px-2 py-0.5 text-[11px] text-foreground placeholder:text-muted-foreground/55 focus:border-primary/60 focus:outline-none"
                    />
                    <input
                      value={saveMemoDraft}
                      onChange={(e) => setSaveMemoDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") saveTakeToLibrary(false);
                      }}
                      placeholder={t("waveform.memoPlaceholder")}
                      className="w-52 rounded-md border border-border bg-background/70 px-2 py-0.5 text-[11px] text-foreground placeholder:text-muted-foreground/55 focus:border-primary/60 focus:outline-none"
                    />
                    <button
                      onClick={() => saveTakeToLibrary(false)}
                      className="flex items-center gap-1 rounded-md border border-primary/45 bg-primary/15 px-2 py-0.5 text-[11px] font-medium text-primary transition-colors hover:bg-primary/25"
                    >
                      <Bookmark className="h-3 w-3" />
                      {t("waveform.save")}
                    </button>
                    <button
                      onClick={() => saveTakeToLibrary(true)}
                      title={t("waveform.saveFav")}
                      className="flex items-center gap-1 rounded-md border border-amber-400/40 bg-amber-400/10 px-2 py-0.5 text-[11px] font-medium text-amber-300 transition-colors hover:bg-amber-400/20"
                    >
                      <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                    </button>
                  </div>
                )
              )}
            </div>

            <div className="min-h-0 flex-1 p-1.5">
              <Waveform
                data={result?.waveform ?? []}
                duration={result?.duration ?? 0}
                startSec={playhead}
                regionEndSec={regionEnd}
                playing={playing}
                loop={loop}
                speed={speed}
                onSeek={handleWaveformSeek}
                onSelectRegion={handleWaveformRegion}
              />
            </div>
          </div>

          {/* 프로 오디오급 연속 RTA 스펙트럼 */}
          <SpectrumPanel
            inputIdx={devices.inputIdx}
            devicesLoaded={devices.loaded}
            recording={recording}
            freqs={spec.freqs}
            db={spec.db}
            formant={formant}
            showFormants={showFormants}
            tractCeiling={tractCeiling}
            frozen={specFrozen}
            onShowFormantsChange={setShowFormants}
            onTractCeilingChange={setTractCeiling}
            onFrozenChange={setSpecFrozen}
          />

          {/* 하단 스튜디오 음정 + 센트 바 튜너 */}
          <PitchView pitch={pitch} />
        </div>

        {/* 우측 — 녹음/볼륨/배속 컨트롤 · 스케일 연습 · 임시 테이크 & 즐겨찾기 보관함 */}
        <div className="flex min-h-0 flex-col gap-2.5">
          <Transport
            recording={recording}
            playing={playing}
            canPlay={!!result && result.duration > 0}
            autoPlay={autoPlay}
            loop={loop}
            volume={volume}
            muted={muted}
            autoLevel={autoLevel}
            speed={speed}
            rms={rms}
            peak={peak}
            elapsed={elapsed}
            onRecordToggle={onRecordToggle}
            onPlay={() => playCurrent(playhead)}
            onStop={stopPlay}
            onAutoPlayChange={setAutoPlay}
            onLoopChange={handleLoopChange}
            onVolumeChange={(v) => {
              if (muted && v > 0) setMuted(false);
              setVolume(v);
            }}
            onMuteToggle={() => setMuted((m) => !m)}
            onAutoLevelChange={setAutoLevel}
            onSpeedChange={handleSpeedChange}
          />

          <ScalePractice guideVolume={guideVolume} onGuideVolumeChange={setGuideVolume} />

          <SessionBar
            scratchTakes={scratchTakes}
            activeScratchId={activeScratchId}
            sessions={sessions}
            currentSessionId={currentSessionId}
            playing={playing}
            onSelectScratch={selectScratch}
            onSaveScratch={(scId, fav) => saveTakeToLibrary(fav, scId)}
            onLoadSession={loadSession}
            onPlaySession={playSession}
            onStopPlay={stopPlay}
            onDeleteSession={deleteSession}
            onUpdateMeta={updateSessionMeta}
            onToggleFavorite={toggleFavorite}
            onClearUntitled={clearUntitled}
          />
        </div>
      </main>

      <StatusBar
        inputLabel={devices.inputLabel}
        outputLabel={devices.outputLabel}
        status={t(status.key, status.vars)}
        recording={recording}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <Settings open={settingsOpen} onClose={() => setSettingsOpen(false)} devices={devices} />
      {!onboarded && <Welcome devices={devices} onDone={completeOnboarding} />}
    </div>
  );
}
