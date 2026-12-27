import {
  DEFAULT_WORD_SORT,
  LANGUAGE_NAMES,
  TRANSLATION_RUN_POLL_MS,
  WORDS_PAGE_SIZE,
  type StartTranslationRunRequest,
  type TrajectoryDetailResponse,
  type TranslationRun,
  type TranslationRunScope,
  type UploadResponse,
  type WordLookup,
  type WordPageResponse,
} from "@vocab/contracts";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { useAuth } from "./AuthProvider.tsx";
import { PracticeSection } from "./PracticeSection.tsx";
import { Upload } from "./Upload.tsx";
import {
  getTrajectory,
  getTranslationRun,
  getWordTranslation,
  listWordLookups,
  listWords,
  startTranslationRun,
  translateWord,
} from "./api.ts";
import { TranslationPanel, type TranslationState } from "./Translation.tsx";

const pad = (n: number): string => String(n).padStart(2, "0");

function formatDate(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getFullYear())}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function formatDateTime(ms: number): string {
  const d = new Date(ms);
  return `${formatDate(ms)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

type Opened = { kind: "loading" } | { kind: "error"; message: string } | { kind: "ok"; lookups: WordLookup[] };

/** `book` is the filter the page was loaded with: after a book change, the old page stays until the new one arrives. */
type Words =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ok"; page: WordPageResponse; book: string | undefined };

/** The ticked words by id, on every page, each with whether it is translated. */
type Selection = ReadonlyMap<string, boolean>;

const wrap = { overflowWrap: "anywhere" } as const;

/** Sets the confirmation apart from the action buttons above it and the table below it. */
const confirmationBox = {
  margin: "16px 0",
  padding: 16,
  border: "2px solid #1a56db",
  borderRadius: 8,
  background: "#eef4ff",
  color: "#1a1a1a",
} as const;

/** The confirmation's main button, filled so that it stands out from "Cancel", and grey when disabled. */
const startButton = (disabled: boolean) => {
  const fill = disabled ? "#d1d5db" : "#1a56db";
  return {
    minHeight: 44,
    padding: "0 24px",
    border: `1px solid ${fill}`,
    borderRadius: 4,
    background: fill,
    color: disabled ? "#4b5563" : "#ffffff",
    fontWeight: "bold",
  } as const;
};

const runStatus = ({ total, translated, failed, endedAt }: TranslationRun): string =>
  endedAt === null
    ? `Translating: ${String(translated + failed)} of ${String(total)}, ${String(failed)} failed`
    : `${String(translated)} translated, ${String(failed)} failed`;

type Detail = { kind: "loading" } | { kind: "error"; message: string } | { kind: "ok"; detail: TrajectoryDetailResponse };

export function TrajectoryPage(): ReactNode {
  const auth = useAuth();
  const { id } = useParams();
  const trajectoryId = id ?? "";
  const [state, setState] = useState<Detail>({ kind: "loading" });
  const [notFound, setNotFound] = useState(false);
  const [params, setParams] = useSearchParams();
  const book = params.get("book") ?? undefined;
  const sort = params.get("sort") ?? DEFAULT_WORD_SORT;
  const pageParam = params.get("page") ?? "1";
  const [refresh, setRefresh] = useState(0);
  /** Rises with each first translation of a word, which changes the practice section but loads no words again. */
  const [firstTranslations, setFirstTranslations] = useState(0);
  const [words, setWords] = useState<Words>({ kind: "loading" });
  const [opened, setOpened] = useState<Record<string, Opened>>({});
  const [translations, setTranslations] = useState<Record<string, TranslationState>>({});
  const [selection, setSelection] = useState<Selection>(new Map());
  const [selectionBook, setSelectionBook] = useState(book);
  /** The run action waiting for its confirmation: a new object each time an action is pressed. */
  const [confirming, setConfirming] = useState<{ scope: TranslationRunScope } | undefined>(undefined);
  const confirmationRef = useRef<HTMLDivElement>(null);
  const startRef = useRef<HTMLButtonElement>(null);
  /** The button of the action being confirmed. */
  const confirmedActionRef = useRef<HTMLButtonElement>(null);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | undefined>(undefined);
  /** The trajectory's latest run: null when it never had one, undefined until that is known. */
  const [run, setRun] = useState<TranslationRun | null | undefined>(undefined);
  const unfinishedRunId = run?.endedAt === null ? run.id : undefined;
  const running = unfinishedRunId !== undefined;
  // The book is in the address, so the browser's Back changes it too, not only the list.
  if (selectionBook !== book) {
    setSelectionBook(book);
    setSelection(new Map());
  }
  const hasWords = state.kind === "ok" && state.detail.wordCount > 0;

  /** Brings the ticked ones of these words up to date with whether they are translated. */
  const updateSelection = (latest: readonly { id: string; translated: boolean }[]): void => {
    setSelection((s) => new Map([...s, ...latest.filter((w) => s.has(w.id)).map((w) => [w.id, w.translated] as const)]));
  };

  const tick = (wordId: string, translated: boolean, ticked: boolean): void => {
    setSelection((s) => {
      const next = new Map(s);
      if (ticked) next.set(wordId, translated);
      else next.delete(wordId);
      return next;
    });
  };

  useEffect(() => {
    if (!hasWords) return;
    const flag = { cancelled: false };
    void (async () => {
      const token = await auth.getAccessToken();
      if (token === null) return;
      const result = await listWords(token, trajectoryId, { book, sort, page: Number(pageParam) });
      if (flag.cancelled) return;
      setOpened({});
      setTranslations({});
      setWords(result.ok ? { kind: "ok", page: result.value, book } : { kind: "error", message: result.message });
      if (result.ok) updateSelection(result.value.words);
    })();
    return () => {
      flag.cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trajectoryId, hasWords, book, sort, pageParam, refresh]);

  useEffect(() => {
    const closed = new AbortController();
    const isClosed = (): boolean => closed.signal.aborted;
    void (async () => {
      const token = await auth.getAccessToken();
      if (token === null || isClosed()) return;
      const result = await getTranslationRun(token, trajectoryId);
      if (isClosed() || !result.ok) return;
      // A run started before this answer came is the later one.
      setRun((current) => (current === undefined ? result.value.run : current));
    })();
    return () => {
      closed.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trajectoryId]);

  // Follows an unfinished run until it ends. The next request is only planned after the previous
  // answer, so no two are sent less than the poll time apart. A failed one is tried again.
  useEffect(() => {
    if (unfinishedRunId === undefined) return;
    const closed = new AbortController();
    const isClosed = (): boolean => closed.signal.aborted;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const planNext = (): void => {
      timer = setTimeout(() => void poll(), TRANSLATION_RUN_POLL_MS);
    };
    const poll = async (): Promise<void> => {
      const token = await auth.getAccessToken();
      if (isClosed()) return;
      const result = token === null ? undefined : await getTranslationRun(token, trajectoryId);
      if (isClosed()) return;
      if (result?.ok !== true) {
        planNext();
        return;
      }
      const latest = result.value.run;
      setRun(latest);
      if (latest?.id === unfinishedRunId && latest.endedAt === null) {
        planNext();
        return;
      }
      // The run ended: load the counts and marks again. Which ticked words of other pages it
      // translated is not known, so the ticks are cleared rather than confirmed with a wrong count.
      setSelection(new Map());
      setRefresh((n) => n + 1);
    };
    planNext();
    return () => {
      closed.abort();
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trajectoryId, unfinishedRunId]);

  const toggle = (wordId: string): void => {
    if (opened[wordId] !== undefined) {
      setOpened((o) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== wordId)));
      setTranslations((t) => Object.fromEntries(Object.entries(t).filter(([k]) => k !== wordId)));
      return;
    }
    setOpened((o) => ({ ...o, [wordId]: { kind: "loading" } }));
    setTranslations((t) => ({ ...t, [wordId]: { kind: "loading" } }));
    void (async () => {
      const token = await auth.getAccessToken();
      if (token === null) return;
      const result = await getWordTranslation(token, trajectoryId, wordId);
      setTranslations((t) =>
        t[wordId] === undefined
          ? t
          : {
              ...t,
              [wordId]:
                result.ok && result.value.translation !== null
                  ? { kind: "done", translation: result.value.translation, again: "idle" }
                  : { kind: "none" },
            },
      );
    })();
    void (async () => {
      const token = await auth.getAccessToken();
      if (token === null) return;
      const result = await listWordLookups(token, trajectoryId, wordId, book);
      setOpened((o) =>
        o[wordId] === undefined
          ? o
          : {
              ...o,
              [wordId]: result.ok ? { kind: "ok", lookups: result.value.lookups } : { kind: "error", message: result.message },
            },
      );
    })();
  };

  /** Counts and marks a word translated from its open row, without loading the page again. */
  const markTranslated = (wordId: string): void => {
    updateSelection([{ id: wordId, translated: true }]);
    setWords((current) => {
      if (current.kind !== "ok" || !current.page.words.some((w) => w.id === wordId && !w.translated)) return current;
      const { page } = current;
      return {
        ...current,
        page: {
          ...page,
          words: page.words.map((w) => (w.id === wordId ? { ...w, translated: true } : w)),
          translatedCount: page.translatedCount + 1,
        },
      };
    });
  };

  /** Opens the confirmation of an action, or closes it. */
  const showConfirmation = (action: TranslationRunScope | undefined): void => {
    setConfirming(action === undefined ? undefined : { scope: action });
    setStartError(undefined);
  };

  // Runs once for each press of an action, so no other render takes the focus or scrolls. The whole
  // box is scrolled to, not only "Start", and "nearest" leaves the page alone when it is on screen.
  useEffect(() => {
    if (confirming === undefined) return;
    startRef.current?.focus({ preventScroll: true });
    confirmationRef.current?.scrollIntoView({ block: "nearest" });
  }, [confirming]);

  const cancelConfirmation = (): void => {
    confirmedActionRef.current?.focus();
    showConfirmation(undefined);
  };

  const start = (scope: TranslationRunScope): void => {
    if (starting) return;
    const request: StartTranslationRunRequest =
      scope === "selected"
        ? { scope, wordIds: [...selection.keys()] }
        : { scope, ...(book === undefined ? {} : { book }) };
    setStarting(true);
    setStartError(undefined);
    void (async () => {
      const token = await auth.getAccessToken();
      const result = token === null ? undefined : await startTranslationRun(token, trajectoryId, request);
      setStarting(false);
      if (result?.ok === true) {
        setConfirming(undefined);
        setRun(result.value.run);
      } else if (result !== undefined) setStartError(result.message);
    })();
  };

  const translate = (wordId: string): void => {
    const shown = translations[wordId];
    if (shown?.kind === "translating" || (shown?.kind === "done" && shown.again === "translating")) return;
    // A translated word is translated again: its old translation stays shown until the new one arrives.
    const again = shown?.kind === "done";
    setTranslations((t) => ({ ...t, [wordId]: again ? { ...shown, again: "translating" } : { kind: "translating" } }));
    void (async () => {
      const token = await auth.getAccessToken();
      const result = token === null ? undefined : await translateWord(token, trajectoryId, wordId, { again });
      const translation = result?.ok === true ? result.value.translation : null;
      if (translation !== null) {
        markTranslated(wordId);
        if (!again) setFirstTranslations((n) => n + 1);
      }
      setTranslations((t) => {
        const current = t[wordId];
        if (current === undefined) return t;
        if (translation !== null) return { ...t, [wordId]: { kind: "done", translation, again: "idle" } };
        if (!again) return { ...t, [wordId]: { kind: "failed" } };
        // Closed and opened again meanwhile: the stored translation is still loading, so leave it.
        return current.kind === "done" ? { ...t, [wordId]: { ...current, again: "failed" } } : t;
      });
    })();
  };

  const setChoice = (key: "book" | "sort", value: string): void => {
    if (key === "book") showConfirmation(undefined);
    const next = new URLSearchParams(params);
    next.delete("page");
    if (value === "" || (key === "sort" && value === DEFAULT_WORD_SORT)) next.delete(key);
    else next.set(key, value);
    setParams(next);
  };

  const onUploaded = (r: UploadResponse): void => {
    if (r.wordsAdded + r.lookupsAdded <= 0) return;
    const next = new URLSearchParams(params);
    next.delete("page");
    setParams(next);
    setRefresh((n) => n + 1);
  };

  const goToPage = (p: number): void => {
    const next = new URLSearchParams(params);
    if (p <= 1) next.delete("page");
    else next.set("page", String(p));
    setParams(next);
  };

  useEffect(() => {
    const flag = { cancelled: false };
    void (async () => {
      const token = await auth.getAccessToken();
      if (token === null) return;
      const result = await getTrajectory(token, trajectoryId);
      if (flag.cancelled) return;
      if (result.ok) {
        setNotFound(false);
        setState({ kind: "ok", detail: result.value });
      } else if (result.message === "Trajectory not found") {
        setNotFound(true);
      } else {
        setState({ kind: "error", message: result.message });
      }
    })();
    return () => {
      flag.cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trajectoryId, refresh]);

  if (notFound) {
    return (
      <main>
        <p>Trajectory not found</p>
      </main>
    );
  }

  const detail = state.kind === "ok" ? state.detail : undefined;
  return (
    <main style={{ maxWidth: "100%", boxSizing: "border-box" }}>
      <p>
        <Link to="/">&lt;&lt;&lt;</Link>
      </p>
      {state.kind === "error" && <p role="alert">{state.message}</p>}
      {detail !== undefined && (
        <>
          <h1 style={wrap}>{detail.trajectory.name}</h1>
          <p>
            {LANGUAGE_NAMES[detail.trajectory.foreignLanguage]} → {LANGUAGE_NAMES[detail.trajectory.ownLanguage]}
          </p>
          <p>{`${String(detail.bookCount)} books, ${String(detail.wordCount)} words, ${String(detail.lookupCount)} lookups`}</p>
          <Upload trajectoryId={trajectoryId} onUploaded={onUploaded} />
          <PracticeSection key={trajectoryId} trajectoryId={trajectoryId} refreshKey={refresh + firstTranslations} />
          {detail.wordCount === 0 && <p>No words yet. Upload a Kindle vocab.db first.</p>}
          {detail.wordCount > 0 && (
            <p>
              <select
                aria-label="Book"
                style={{ minHeight: 44, maxWidth: "100%" }}
                value={book ?? ""}
                onChange={(e) => {
                  setChoice("book", e.target.value);
                }}
              >
                <option value="">{`All books (${String(detail.wordCount)} words)`}</option>
                {detail.books.map((b) => (
                  <option key={b.id} value={b.id} style={wrap}>{`${b.title ?? ""} (${String(b.wordCount)} words)`}</option>
                ))}
              </select>{" "}
              <select
                aria-label="Sort"
                style={{ minHeight: 44, maxWidth: "100%" }}
                value={sort}
                onChange={(e) => {
                  setChoice("sort", e.target.value);
                }}
              >
                <option value="last">Last looked up</option>
                <option value="lookups">Most lookups</option>
                <option value="az">A to Z</option>
              </select>
            </p>
          )}
          {run !== undefined && run !== null && <p>{runStatus(run)}</p>}
          {detail.wordCount > 0 && words.kind === "error" &&<p role="alert">{words.message}</p>}
          {detail.wordCount > 0 && words.kind === "ok" && (
            <>
              <p>{`${String(words.page.translatedCount)} of ${String(words.page.total)} words translated`}</p>
              {(() => {
                const { total, translatedCount } = words.page;
                // Counts of another book, shown until the chosen one's arrive, cannot be confirmed.
                const current = words.book === book;
                const counts = {
                  missing: { translate: total - translatedCount, replace: 0 },
                  all: { translate: total, replace: translatedCount },
                  selected: { translate: selection.size, replace: [...selection.values()].filter(Boolean).length },
                };
                const actions: { scope: TranslationRunScope; label: string }[] = [
                  { scope: "missing", label: "Translate missing" },
                  { scope: "all", label: "Translate all" },
                  { scope: "selected", label: "Translate selected" },
                ];
                const confirmed = confirming === undefined ? undefined : counts[confirming.scope];
                // Unticking can empty a selection whose confirmation is open, and the page can learn of
                // an unfinished run after it was opened.
                const startDisabled = starting || running || confirmed?.translate === 0;
                return (
                  <>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                      {actions.map(({ scope, label }) => (
                        <button
                          key={scope}
                          ref={confirming?.scope === scope ? confirmedActionRef : undefined}
                          type="button"
                          style={{ minHeight: 44 }}
                          disabled={!current || starting || running || counts[scope].translate === 0}
                          onClick={() => {
                            showConfirmation(scope);
                          }}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    {confirming !== undefined && confirmed !== undefined && current && (
                      <div ref={confirmationRef} role="group" aria-label="Confirm the translation" style={confirmationBox}>
                        <p style={{ margin: "0 0 16px" }}>
                          {`Words to translate: ${String(confirmed.translate)}. Translations to replace: ${String(confirmed.replace)}.`}
                        </p>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                          <button
                            ref={startRef}
                            type="button"
                            style={startButton(startDisabled)}
                            disabled={startDisabled}
                            onClick={() => {
                              start(confirming.scope);
                            }}
                          >
                            Start
                          </button>
                          <button
                            type="button"
                            style={{ minHeight: 44 }}
                            disabled={starting}
                            onClick={cancelConfirmation}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                    {startError !== undefined && (
                      <p role="alert" style={wrap}>
                        {startError}
                      </p>
                    )}
                  </>
                );
              })()}
              <table style={{ width: "100%" }}>
                <thead>
                  <tr>
                    <th>Word</th>
                    <th>Lookups</th>
                    <th>Last lookup</th>
                    <th>Book</th>
                  </tr>
                </thead>
                <tbody>
                  {words.page.words.map((w) => {
                    const label =
                      w.stem !== null && w.stem.toLowerCase() !== (w.word ?? "").toLowerCase()
                        ? `${w.word ?? ""} (${w.stem})`
                        : (w.word ?? "");
                    const open = opened[w.id];
                    return [
                      <tr key={w.id}>
                        <td style={wrap}>
                          <input
                            type="checkbox"
                            aria-label={`Select ${w.word ?? ""}`}
                            style={{ minHeight: 44, minWidth: 24, margin: 0, verticalAlign: "middle" }}
                            checked={selection.has(w.id)}
                            // Rows of another book, shown until the chosen one's arrive, cannot be ticked.
                            disabled={words.book !== book}
                            onChange={(e) => {
                              tick(w.id, w.translated, e.target.checked);
                            }}
                          />{" "}
                          <button
                            type="button"
                            aria-expanded={open !== undefined}
                            style={{ minHeight: 44, maxWidth: "100%", overflowWrap: "anywhere" }}
                            onClick={() => {
                              toggle(w.id);
                            }}
                          >
                            {label}
                          </button>
                          {w.translated && (
                            <>
                              {" "}
                              <span role="img" aria-label="Translated">
                                ✓
                              </span>
                            </>
                          )}
                        </td>
                        <td>{w.lookupCount}</td>
                        <td>{w.lastLookedUpAt === null ? "" : formatDate(w.lastLookedUpAt)}</td>
                        <td style={wrap}>
                          {`${w.lastBookTitle ?? ""}${w.otherBookCount > 0 ? ` +${String(w.otherBookCount)} more` : ""}`}
                        </td>
                      </tr>,
                      open !== undefined && (
                        <tr key={`${w.id}/lookups`}>
                          <td colSpan={4}>
                            {open.kind === "loading" && <p>Loading…</p>}
                            {open.kind === "error" && <p role="alert">{open.message}</p>}
                            {open.kind === "ok" && translations[w.id] !== undefined && (
                              <TranslationPanel
                                word={w.word}
                                state={translations[w.id] as TranslationState}
                                onTranslate={() => {
                                  translate(w.id);
                                }}
                              />
                            )}
                            {open.kind === "ok" && (
                              <ul style={{ paddingLeft: 16, margin: 0 }}>
                                {open.lookups.map((l) => {
                                  const tState = translations[w.id];
                                  const link =
                                    tState?.kind === "done"
                                      ? tState.translation.sentences.find((x) => x.lookupId === l.id)
                                      : undefined;
                                  return (
                                  <li key={l.id} style={{ marginBottom: 8 }}>
                                    <div style={wrap}>{l.sentence ?? "No sentence stored"}</div>
                                    {link !== undefined && <div style={wrap}>{`${String(link.meaning)}. ${link.translation}`}</div>}
                                    <div>
                                      <span style={wrap}>{l.bookTitle ?? ""}</span>{" "}
                                      <span>{l.lookedUpAt === null ? "" : formatDateTime(l.lookedUpAt)}</span>
                                    </div>
                                  </li>
                                  );
                                })}
                              </ul>
                            )}
                          </td>
                        </tr>
                      ),
                    ];
                  })}
                </tbody>
              </table>
              {(() => {
                const pages = Math.max(1, Math.ceil(words.page.total / WORDS_PAGE_SIZE));
                const current = words.page.page;
                return (
                  <p>
                    <button
                      type="button"
                      style={{ minHeight: 44 }}
                      disabled={current <= 1}
                      onClick={() => {
                        goToPage(current - 1);
                      }}
                    >
                      Previous
                    </button>{" "}
                    <span>{`Page ${String(current)} of ${String(pages)}`}</span>{" "}
                    <button
                      type="button"
                      style={{ minHeight: 44 }}
                      disabled={current >= pages}
                      onClick={() => {
                        goToPage(current + 1);
                      }}
                    >
                      Next
                    </button>
                  </p>
                );
              })()}
            </>
          )}
        </>
      )}
    </main>
  );
}
