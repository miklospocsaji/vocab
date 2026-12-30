import {
  PRACTICE_MESSAGES,
  type AnswerPracticeWordRequest,
  type AnswerPracticeWordResponse,
  type PracticeResult,
  type PracticeSession,
  type PracticeSessionState,
  type PracticeSessionWord,
  type WordLookup,
} from "@vocab/contracts";
import { useEffect, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router";
import { useAuth } from "./AuthProvider.tsx";
import { answerPracticeWord, endPracticeSession, getPracticeSession, listWordLookups } from "./api.ts";
import { PracticeCard } from "./PracticeCard.tsx";
import "./PracticePage.css";

// The practice page: one word of a session at a time, with nothing else on screen, and at the end its result.

type State =
  | { kind: "loading" }
  | { kind: "not-found" }
  | { kind: "error"; message: string }
  | { kind: "ok"; session: PracticeSession };

/** The index of the word to show: the first one without an answer, or -1 when every word has one. */
function nextWordIndex(words: readonly PracticeSessionWord[]): number {
  return words.findIndex((w) => w.answer === null);
}

/** The session with a stored answer and the state that the API gave with it. */
function withAnswer(session: PracticeSession, { answer, session: state }: AnswerPracticeWordResponse): PracticeSession {
  return { ...session, ...state, words: session.words.map((w) => (w.wordId === answer.wordId ? { ...w, answer } : w)) };
}

/** The books of a word's lookups in their order, each named once, without its subtitle; one without a title is left out. */
function bookNames(lookups: readonly WordLookup[]): string[] {
  const names = lookups.map((l) => l.bookTitle?.split(": ")[0] ?? "");
  return [...new Set(names)].filter((name) => name !== "");
}

/** The result of an ended session, from the API's counts, and the way back to the trajectory. */
function SessionResult({ result, trajectoryId }: { result: PracticeResult; trajectoryId: string }): ReactNode {
  const { words, answered, right, wrong, dontKnow, hints } = result;
  const counts = [
    `${String(right)} right`,
    `${String(wrong)} wrong`,
    `${String(dontKnow)} don't know`,
    `${String(hints)} ${hints === 1 ? "hint" : "hints"}`,
  ];
  return (
    <>
      <p>{`${String(answered)} of ${String(words)} words: ${counts.join(", ")}`}</p>
      <div className="row">
        <Link className="btn main" to={`/trajectories/${encodeURIComponent(trajectoryId)}`}>
          Back to the trajectory
        </Link>
      </div>
    </>
  );
}

export function PracticePage(): ReactNode {
  const auth = useAuth();
  const { id = "", sessionId = "" } = useParams();
  const [state, setState] = useState<State>({ kind: "loading" });
  /** The books of the word they were loaded for, which can be the word before the one shown. */
  const [loadedBooks, setLoadedBooks] = useState<{ wordId: string; names: string[] } | undefined>(undefined);

  const session = state.kind === "ok" ? state.session : undefined;
  const index = session === undefined ? -1 : nextWordIndex(session.words);
  // Undefined once the session has ended or no word is left: then the page shows the result.
  const word = session?.endedAt === null ? session.words[index] : undefined;
  const wordId = word?.wordId;

  useEffect(() => {
    const flag = { cancelled: false };
    void (async () => {
      const token = await auth.getAccessToken();
      if (token === null) return;
      const result = await getPracticeSession(token, id, sessionId);
      if (flag.cancelled) return;
      if (result.ok) setState({ kind: "ok", session: result.value });
      else if (result.status === 404) setState({ kind: "not-found" });
      else setState({ kind: "error", message: result.message });
    })();
    return () => {
      flag.cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, sessionId]);

  // Asks for the shown word's books. A failure is not told: the card then has no line of books.
  useEffect(() => {
    if (wordId === undefined) return;
    const flag = { cancelled: false };
    void (async () => {
      const token = await auth.getAccessToken();
      if (token === null) return;
      const result = await listWordLookups(token, id, wordId);
      if (flag.cancelled || !result.ok) return;
      setLoadedBooks({ wordId, names: bookNames(result.value.lookups) });
    })();
    return () => {
      flag.cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, wordId]);

  const send = async (answer: AnswerPracticeWordRequest): Promise<AnswerPracticeWordResponse | undefined> => {
    const token = await auth.getAccessToken();
    const result = token === null ? undefined : await answerPracticeWord(token, id, sessionId, answer);
    return result?.ok === true ? result.value : undefined;
  };

  const end = async (): Promise<PracticeSessionState | undefined> => {
    const token = await auth.getAccessToken();
    const result = token === null ? undefined : await endPracticeSession(token, id, sessionId);
    return result?.ok === true ? result.value : undefined;
  };

  return (
    <main className={word === undefined ? "page practice" : "practice practice-session"}>
      {state.kind === "loading" && <p>Loading…</p>}
      {state.kind === "not-found" && <p>{PRACTICE_MESSAGES.sessionNotFound}</p>}
      {state.kind === "error" && (
        <p className="msg bad" role="alert">
          {state.message}
        </p>
      )}
      {session !== undefined && word !== undefined && (
        <PracticeCard
          key={word.wordId}
          word={word}
          books={loadedBooks?.wordId === word.wordId ? loadedBooks.names : []}
          index={index}
          total={session.words.length}
          send={send}
          onDone={(response) => {
            setState({ kind: "ok", session: withAnswer(session, response) });
          }}
          end={end}
          onEnded={(ended) => {
            setState({ kind: "ok", session: { ...session, ...ended } });
          }}
        />
      )}
      {session !== undefined && word === undefined && <SessionResult result={session.result} trajectoryId={id} />}
    </main>
  );
}
