import {
  PRACTICE_MESSAGES,
  type AnswerPracticeWordRequest,
  type AnswerPracticeWordResponse,
  type PracticeAnswerResult,
  type PracticeResult,
  type PracticeSession,
  type PracticeSessionState,
  type PracticeSessionWord,
} from "@vocab/contracts";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router";
import { useAuth } from "./AuthProvider.tsx";
import { answerPracticeWord, endPracticeSession, getPracticeSession } from "./api.ts";
import { TranslationMeanings } from "./Translation.tsx";

// The practice page: one word of a session at a time, with nothing else on screen, and at the end its result.

type State =
  | { kind: "loading" }
  | { kind: "not-found" }
  | { kind: "error"; message: string }
  | { kind: "ok"; session: PracticeSession };

/** `asking` until the user says whether they know the word; both other phases show its meaning. */
type Phase = "asking" | "judging" | "dont-know";

/** Where saving the word's answer stands; `stored` is a saved "Don't know" that waits for "Next". */
type Save =
  | { kind: "idle" | "saving" | "failed" }
  | { kind: "stored"; response: AnswerPracticeWordResponse };

/** Where the request of "End Practice" stands. */
type End = "idle" | "ending" | "failed";

const wrap = { overflowWrap: "anywhere" } as const;

/** Text and background of each kind of button, all with a contrast above 4.5:1. */
const BUTTON_COLOURS = {
  gotIt: { color: "#ffffff", backgroundColor: "#166534" },
  hint: { color: "#1a1a1a", backgroundColor: "#facc15" },
  dontKnow: { color: "#ffffff", backgroundColor: "#b91c1c" },
  other: { color: "#1a1a1a", backgroundColor: "#f3f4f6" },
} as const;

const buttonStyle = (kind: keyof typeof BUTTON_COLOURS) =>
  ({
    ...BUTTON_COLOURS[kind],
    minHeight: 44,
    maxWidth: "100%",
    padding: "0 24px",
    border: "1px solid #4b5563",
    borderRadius: 4,
  }) as const;

/** The index of the word to show: the first one without an answer, or -1 when every word has one. */
function nextWordIndex(words: readonly PracticeSessionWord[]): number {
  return words.findIndex((w) => w.answer === null);
}

/** The session with a stored answer and the state that the API gave with it. */
function withAnswer(session: PracticeSession, { answer, session: state }: AnswerPracticeWordResponse): PracticeSession {
  return { ...session, ...state, words: session.words.map((w) => (w.wordId === answer.wordId ? { ...w, answer } : w)) };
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
      <Link
        to={`/trajectories/${encodeURIComponent(trajectoryId)}`}
        style={{ display: "inline-flex", alignItems: "center", minHeight: 44 }}
      >
        Back to the trajectory
      </Link>
    </>
  );
}

/**
 * One word with its answer controls and "End Practice". Rendered with the word's id as key, so each
 * word starts afresh. `send` and `end` resolve to undefined when they failed; `onDone` moves on from
 * the word, and `onEnded` from the session.
 */
function PracticeWord({
  word,
  send,
  onDone,
  end,
  onEnded,
}: {
  word: PracticeSessionWord;
  send: (answer: AnswerPracticeWordRequest) => Promise<AnswerPracticeWordResponse | undefined>;
  onDone: (response: AnswerPracticeWordResponse) => void;
  end: () => Promise<PracticeSessionState | undefined>;
  onEnded: (state: PracticeSessionState) => void;
}): ReactNode {
  const [phase, setPhase] = useState<Phase>("asking");
  const [hinted, setHinted] = useState(false);
  const [save, setSave] = useState<Save>({ kind: "idle" });
  // Apart from `save`, so a "Don't know" that is stored stays so when ending fails.
  const [ending, setEnding] = useState<End>("idle");
  // Unlike `Date.now()`, `performance.now()` does not jump when the device's clock changes.
  const shownAt = useRef(0);
  const answerMs = useRef(0);
  useEffect(() => {
    shownAt.current = performance.now();
  }, []);

  /** Stops the word's time, which every later try to save the answer sends. */
  const stopTime = () => {
    answerMs.current = Math.round(performance.now() - shownAt.current);
  };

  /** Sends the answer. Once it is stored, the page moves on, or with `stay` waits for "Next". */
  const saveAnswer = async (result: PracticeAnswerResult, { stay }: { stay: boolean }) => {
    setSave({ kind: "saving" });
    setEnding("idle");
    const response = await send({ wordId: word.wordId, hintUsed: hinted, result, answerMs: answerMs.current });
    if (response === undefined) setSave({ kind: "failed" });
    else if (stay) setSave({ kind: "stored", response });
    else onDone(response);
  };

  const endPractice = async () => {
    setEnding("ending");
    const state = await end();
    if (state === undefined) setEnding("failed");
    else onEnded(state);
  };

  // Only one request at a time, so an answer and the end never overtake each other.
  const busy = save.kind === "saving" || ending === "ending";
  const failed = !busy && (save.kind === "failed" || ending === "failed");
  return (
    <>
      <h1 style={wrap}>{word.word}</h1>
      {hinted && <p style={wrap}>{word.sentence}</p>}
      {phase !== "asking" && <TranslationMeanings word={word.word} translation={word.translation} />}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {phase === "asking" && (
          <>
            <button
              type="button"
              style={buttonStyle("gotIt")}
              disabled={busy}
              onClick={() => {
                stopTime();
                setEnding("idle");
                setPhase("judging");
              }}
            >
              Got it
            </button>
            {word.sentence !== null && !hinted && (
              <button
                type="button"
                style={buttonStyle("hint")}
                disabled={busy}
                onClick={() => {
                  setHinted(true);
                }}
              >
                Hint
              </button>
            )}
            <button
              type="button"
              style={buttonStyle("dontKnow")}
              disabled={busy}
              onClick={() => {
                stopTime();
                setPhase("dont-know");
                void saveAnswer("dont-know", { stay: true });
              }}
            >
              Don&apos;t know
            </button>
          </>
        )}
        {phase === "judging" && (
          <>
            <button
              type="button"
              style={buttonStyle("other")}
              disabled={busy}
              onClick={() => void saveAnswer("right", { stay: false })}
            >
              I was right
            </button>
            <button
              type="button"
              style={buttonStyle("other")}
              disabled={busy}
              onClick={() => void saveAnswer("wrong", { stay: false })}
            >
              I was wrong
            </button>
          </>
        )}
        {phase === "dont-know" && (
          <button
            type="button"
            style={buttonStyle("other")}
            disabled={busy}
            onClick={() => {
              if (save.kind === "stored") onDone(save.response);
              else void saveAnswer("dont-know", { stay: false });
            }}
          >
            Next
          </button>
        )}
      </div>
      {failed && <p role="alert">Saving failed. Try again.</p>}
      <p>
        <button type="button" style={buttonStyle("other")} disabled={busy} onClick={() => void endPractice()}>
          End Practice
        </button>
      </p>
    </>
  );
}

export function PracticePage(): ReactNode {
  const auth = useAuth();
  const { id = "", sessionId = "" } = useParams();
  const [state, setState] = useState<State>({ kind: "loading" });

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

  const session = state.kind === "ok" ? state.session : undefined;
  const index = session === undefined ? -1 : nextWordIndex(session.words);
  // Undefined once the session has ended or no word is left: then the page shows the result.
  const word = session?.endedAt === null ? session.words[index] : undefined;
  return (
    <main style={{ maxWidth: "100%", boxSizing: "border-box" }}>
      {state.kind === "loading" && <p>Loading…</p>}
      {state.kind === "not-found" && <p>{PRACTICE_MESSAGES.sessionNotFound}</p>}
      {state.kind === "error" && (
        <p role="alert" style={wrap}>
          {state.message}
        </p>
      )}
      {session !== undefined && word !== undefined && (
        <>
          <p>{`${String(index + 1)} of ${String(session.words.length)}`}</p>
          <PracticeWord
            key={word.wordId}
            word={word}
            send={send}
            onDone={(response) => {
              setState({ kind: "ok", session: withAnswer(session, response) });
            }}
            end={end}
            onEnded={(ended) => {
              setState({ kind: "ok", session: { ...session, ...ended } });
            }}
          />
        </>
      )}
      {session !== undefined && word === undefined && <SessionResult result={session.result} trajectoryId={id} />}
    </main>
  );
}
