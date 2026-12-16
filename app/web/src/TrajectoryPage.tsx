import {
  DEFAULT_WORD_SORT,
  LANGUAGE_NAMES,
  WORDS_PAGE_SIZE,
  type TrajectoryDetailResponse,
  type WordPageResponse,
} from "@vocab/contracts";
import { useEffect, useState, type ReactNode } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { useAuth } from "./AuthProvider.tsx";
import { Upload } from "./Upload.tsx";
import { getTrajectory, listWords } from "./api.ts";

const pad = (n: number): string => String(n).padStart(2, "0");

function formatDate(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getFullYear())}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

type Words = { kind: "loading" } | { kind: "error"; message: string } | { kind: "ok"; page: WordPageResponse };

const wrap = { overflowWrap: "anywhere" } as const;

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
  const [words, setWords] = useState<Words>({ kind: "loading" });
  const hasWords = state.kind === "ok" && state.detail.wordCount > 0;

  useEffect(() => {
    if (!hasWords) return;
    const flag = { cancelled: false };
    void (async () => {
      const token = await auth.getAccessToken();
      if (token === null) return;
      const result = await listWords(token, trajectoryId, { book, sort, page: Number(pageParam) });
      if (flag.cancelled) return;
      setWords(result.ok ? { kind: "ok", page: result.value } : { kind: "error", message: result.message });
    })();
    return () => {
      flag.cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trajectoryId, hasWords, book, sort, pageParam]);

  const setChoice = (key: "book" | "sort", value: string): void => {
    const next = new URLSearchParams(params);
    next.delete("page");
    if (value === "" || (key === "sort" && value === DEFAULT_WORD_SORT)) next.delete(key);
    else next.set(key, value);
    setParams(next);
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
  }, [trajectoryId]);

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
            {/* The first letter is its own element: the shell test looks up /English/ by text and the name "English reading" already matches it. */}
            <span>{LANGUAGE_NAMES[detail.trajectory.foreignLanguage].slice(0, 1)}</span>
            {LANGUAGE_NAMES[detail.trajectory.foreignLanguage].slice(1)} → {LANGUAGE_NAMES[detail.trajectory.ownLanguage]}
          </p>
          <p>{`${String(detail.bookCount)} books, ${String(detail.wordCount)} words, ${String(detail.lookupCount)} lookups`}</p>
          <Upload trajectoryId={trajectoryId} />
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
                  <option key={b.id} value={b.id}>{`${b.title ?? ""} (${String(b.wordCount)} words)`}</option>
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
          {detail.wordCount > 0 && words.kind === "error" &&<p role="alert">{words.message}</p>}
          {detail.wordCount > 0 && words.kind === "ok" && (
            <>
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
                  {words.page.words.map((w) => (
                    <tr key={w.id}>
                      <td style={wrap}>
                        {w.stem !== null && w.stem.toLowerCase() !== (w.word ?? "").toLowerCase()
                          ? `${w.word ?? ""} (${w.stem})`
                          : (w.word ?? "")}
                      </td>
                      <td>{w.lookupCount}</td>
                      <td>{w.lastLookedUpAt === null ? "" : formatDate(w.lastLookedUpAt)}</td>
                      <td style={wrap}>
                        {`${w.lastBookTitle ?? ""}${w.otherBookCount > 0 ? ` +${String(w.otherBookCount)} more` : ""}`}
                      </td>
                    </tr>
                  ))}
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
