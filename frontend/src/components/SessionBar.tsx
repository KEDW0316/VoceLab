import { useEffect, useRef, useState } from "react";
import {
  Bookmark,
  Check,
  Clock,
  FolderHeart,
  Pencil,
  Play,
  Sparkles,
  Square,
  Star,
  StickyNote,
  Trash2,
  X,
} from "lucide-react";
import type { ScratchTake, SessionSummary } from "@/lib/types";
import { useI18n } from "@/lib/i18n";

function fmtDate(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours().toString().padStart(2, "0")}:${d
    .getMinutes()
    .toString()
    .padStart(2, "0")}`;
}

interface Props {
  scratchTakes: ScratchTake[];
  activeScratchId: string | null;
  sessions: SessionSummary[];
  currentSessionId: string | null;
  playing: boolean;
  onSelectScratch: (id: string) => void;
  onSaveScratch: (id: string, favorite: boolean) => void;
  onLoadSession: (id: string) => void;
  onPlaySession: (id: string) => void;
  onStopPlay: () => void;
  onDeleteSession: (id: string) => void;
  onUpdateMeta: (id: string, label: string, memo: string) => void;
  onToggleFavorite: (id: string) => void;
  onClearUntitled: () => void;
}

export function SessionBar({
  scratchTakes,
  activeScratchId,
  sessions,
  currentSessionId,
  playing,
  onSelectScratch,
  onSaveScratch,
  onLoadSession,
  onPlaySession,
  onStopPlay,
  onDeleteSession,
  onUpdateMeta,
  onToggleFavorite,
  onClearUntitled,
}: Props) {
  const { t } = useI18n();
  const [tab, setTab] = useState<"all" | "fav">("all");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [focusField, setFocusField] = useState<"label" | "memo">("label");
  const [labelDraft, setLabelDraft] = useState("");
  const [memoDraft, setMemoDraft] = useState("");
  const [confirmClean, setConfirmClean] = useState(false);

  const titleInputRef = useRef<HTMLInputElement>(null);
  const memoInputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!editingId) return;
    if (focusField === "memo" && memoInputRef.current) {
      memoInputRef.current.focus();
      const len = memoInputRef.current.value.length;
      memoInputRef.current.setSelectionRange(len, len);
    } else if (titleInputRef.current) {
      titleInputRef.current.focus();
      titleInputRef.current.select();
    }
  }, [editingId, focusField]);

  const favCount = sessions.filter((s) => s.favorite).length;
  const untitledUnstarredCount = sessions.filter(
    (s) => !s.favorite && !s.label?.trim() && !s.memo?.trim()
  ).length;

  const sortedSessions = [...sessions].sort((a, b) => {
    const fa = a.favorite ? 1 : 0;
    const fb = b.favorite ? 1 : 0;
    if (fa !== fb) return fb - fa;
    return b.id.localeCompare(a.id);
  });

  const visibleSessions =
    tab === "fav" ? sortedSessions.filter((s) => s.favorite) : sortedSessions;

  const startEdit = (s: SessionSummary, field: "label" | "memo" = "label") => {
    setEditingId(s.id);
    setFocusField(field);
    setLabelDraft(s.label || "");
    setMemoDraft(s.memo || "");
  };

  const commitEdit = (id: string) => {
    onUpdateMeta(id, labelDraft.trim(), memoDraft.trim());
    setEditingId(null);
  };

  return (
    <div className="vl-card flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* 1. 상단: 임시 테이크 비교 */}
      <div className="border-b border-white/[0.06] px-3 py-2">
        <div className="mb-1.5 flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
            <Clock className="h-3.5 w-3.5 text-primary" />
            {t("library.scratchTitle")}
          </span>
          <span className="rounded bg-secondary/70 px-1.5 py-0.5 text-[10px] text-muted-foreground">
            {t("library.scratchHint")}
          </span>
        </div>

        {scratchTakes.length === 0 ? (
          <p className="py-0.5 text-[11px] leading-relaxed text-muted-foreground/75">
            {t("library.scratchEmpty")}
          </p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {scratchTakes.map((sc, idx) => {
              const active = sc.id === activeScratchId && !currentSessionId;
              const tag =
                idx === 0
                  ? t("library.latest")
                  : idx === 1
                    ? t("library.prev")
                    : `#${sc.num}`;
              return (
                <div
                  key={sc.id}
                  className={`flex items-center gap-1 rounded-md border px-2 py-1 text-xs transition-colors ${
                    active
                      ? "border-primary/60 bg-primary/15 text-foreground"
                      : "border-border bg-secondary/40 text-muted-foreground hover:bg-secondary/70 hover:text-foreground"
                  }`}
                >
                  <button
                    onClick={() => onSelectScratch(sc.id)}
                    className="flex items-center gap-1.5 text-left"
                  >
                    <Play className="h-3 w-3 text-primary" />
                    <span className="font-medium">{tag}</span>
                    <span className="num text-[11px] opacity-75">{sc.duration.toFixed(1)}s</span>
                  </button>

                  {sc.saved_id ? (
                    <span
                      className="ml-0.5 text-[10px] text-primary"
                      title={t("waveform.saved")}
                    >
                      ✓
                    </span>
                  ) : (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onSaveScratch(sc.id, false);
                      }}
                      title={t("waveform.save")}
                      className="ml-0.5 rounded p-0.5 text-muted-foreground hover:bg-secondary hover:text-primary"
                    >
                      <Bookmark className="h-3 w-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 2. 보관함 헤더 */}
      <div className="flex items-center justify-between gap-2 border-b border-white/[0.06] px-3 py-2">
        <div className="flex items-center gap-1.5">
          <FolderHeart className="h-3.5 w-3.5 text-primary" />
          <span className="text-xs font-semibold text-muted-foreground">
            {t("library.savedTitle")}
          </span>
        </div>

        <div className="flex items-center gap-1">
          <div className="flex overflow-hidden rounded-md border border-border bg-secondary/30 text-[11px]">
            <button
              onClick={() => setTab("all")}
              className={`px-2 py-0.5 transition-colors ${
                tab === "all"
                  ? "bg-primary/20 font-semibold text-primary"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {t("library.tabAll")} ({sessions.length})
            </button>
            <button
              onClick={() => setTab("fav")}
              className={`px-2 py-0.5 transition-colors ${
                tab === "fav"
                  ? "bg-warning/20 font-semibold text-warning"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {t("library.tabFav")} ({favCount})
            </button>
          </div>

          {untitledUnstarredCount > 0 &&
            (confirmClean ? (
              <div className="flex items-center gap-1">
                <button
                  onClick={() => {
                    setConfirmClean(false);
                    onClearUntitled();
                  }}
                  className="rounded bg-danger/20 px-1.5 py-0.5 text-[10px] font-semibold text-danger hover:bg-danger/30"
                >
                  {t("library.cleanConfirm")} ({untitledUnstarredCount})
                </button>
                <button
                  onClick={() => setConfirmClean(false)}
                  className="rounded p-0.5 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ) : (
              <button
                onClick={() => setConfirmClean(true)}
                title={t("library.cleanTitle")}
                className="flex items-center gap-1 rounded-md border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground transition-colors hover:border-danger/40 hover:text-danger"
              >
                <Sparkles className="h-2.5 w-2.5" />
                {t("library.cleanUntitled")}
              </button>
            ))}
        </div>
      </div>

      {/* 3. 보관함 세로 리스트 (이름 + 메모 동시 표시 & 인라인 편집) */}
      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2">
        {visibleSessions.length === 0 ? (
          <div className="flex h-full items-center justify-center px-4 py-6 text-center text-xs leading-relaxed text-muted-foreground/70">
            {tab === "fav" ? t("library.emptyFav") : t("library.emptyAll")}
          </div>
        ) : (
          visibleSessions.map((s) => {
            const selected = s.id === currentSessionId;
            const isEditing = editingId === s.id;
            const isThisPlaying = selected && playing;

            return (
              <div
                key={s.id}
                onClick={() => {
                  if (!isEditing) onLoadSession(s.id);
                }}
                className={`group rounded-md border px-2.5 py-2 transition-colors cursor-pointer ${
                  selected
                    ? "border-primary/50 bg-primary/12"
                    : "border-transparent bg-secondary/35 hover:bg-secondary/65"
                }`}
              >
                {isEditing ? (
                  <div
                    className="space-y-1.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <input
                      ref={titleInputRef}
                      value={labelDraft}
                      onChange={(e) => setLabelDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          commitEdit(s.id);
                        } else if (e.key === "Escape") {
                          setEditingId(null);
                        }
                      }}
                      placeholder={t("library.renamePlaceholder")}
                      className="w-full rounded border border-primary/60 bg-background px-2 py-1 text-xs font-medium text-foreground outline-none"
                    />
                    <textarea
                      ref={memoInputRef}
                      rows={2}
                      value={memoDraft}
                      onChange={(e) => setMemoDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          commitEdit(s.id);
                        } else if (e.key === "Escape") {
                          setEditingId(null);
                        }
                      }}
                      placeholder={t("library.memoPlaceholder")}
                      className="w-full resize-none rounded border border-border bg-background/90 px-2 py-1 text-[11px] leading-snug text-foreground outline-none focus:border-primary/60"
                    />
                    <div className="flex justify-end gap-1.5">
                      <button
                        onClick={() => setEditingId(null)}
                        className="rounded border border-border px-2 py-0.5 text-[10px] text-muted-foreground hover:bg-secondary hover:text-foreground"
                      >
                        {t("library.cancelEdit")}
                      </button>
                      <button
                        onClick={() => commitEdit(s.id)}
                        className="flex items-center gap-1 rounded bg-primary px-2.5 py-0.5 text-[10px] font-semibold text-primary-foreground hover:opacity-90"
                      >
                        <Check className="h-3 w-3" />
                        {t("library.saveEdit")}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-start gap-2">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleFavorite(s.id);
                      }}
                      title={t("library.favToggle")}
                      className="mt-0.5 shrink-0 rounded p-1 transition-colors hover:bg-secondary"
                    >
                      <Star
                        className={`h-4 w-4 ${
                          s.favorite
                            ? "fill-amber-400 text-amber-400"
                            : "text-muted-foreground/50 hover:text-amber-400"
                        }`}
                      />
                    </button>

                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        if (isThisPlaying) onStopPlay();
                        else onPlaySession(s.id);
                      }}
                      title={t("library.play")}
                      className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary transition-colors hover:bg-primary/30"
                    >
                      {isThisPlaying ? (
                        <Square className="h-3 w-3 fill-current" />
                      ) : (
                        <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />
                      )}
                    </button>

                    <div className="min-w-0 flex-1">
                      <div
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          startEdit(s, "label");
                        }}
                        onClick={(e) => {
                          if (!s.label) {
                            e.stopPropagation();
                            onLoadSession(s.id);
                            startEdit(s, "label");
                          }
                        }}
                        className={`truncate text-xs font-medium ${
                          s.label
                            ? "text-foreground"
                            : "italic text-muted-foreground/75 hover:text-foreground"
                        }`}
                      >
                        {s.label || t("library.untitled")}
                      </div>

                      {s.memo ? (
                        <div
                          onClick={(e) => {
                            e.stopPropagation();
                            startEdit(s, "memo");
                          }}
                          title={t("library.rename")}
                          className="mt-0.5 flex items-start gap-1 text-[11px] leading-snug text-muted-foreground/95 hover:text-foreground"
                        >
                          <StickyNote className="mt-0.5 h-3 w-3 shrink-0 text-primary/75" />
                          <span className="line-clamp-2 whitespace-pre-line">{s.memo}</span>
                        </div>
                      ) : null}

                      <div className="num mt-1 flex items-center gap-2 text-[10px] text-muted-foreground/80">
                        <span>{s.duration.toFixed(1)}s</span>
                        <span>·</span>
                        <span>{fmtDate(s.created_at)}</span>
                        {!s.memo && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              startEdit(s, "memo");
                            }}
                            className="ml-1 rounded px-1 py-0.2 font-sans text-[10px] text-muted-foreground/70 hover:bg-secondary hover:text-primary"
                          >
                            {t("library.addMemo")}
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-0.5">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          startEdit(s, "label");
                        }}
                        title={t("library.rename")}
                        className="rounded p-1 text-muted-foreground/70 transition-colors hover:bg-secondary hover:text-foreground"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteSession(s.id);
                        }}
                        title={t("library.delete")}
                        className="rounded p-1 text-muted-foreground/70 transition-colors hover:bg-secondary hover:text-danger"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
