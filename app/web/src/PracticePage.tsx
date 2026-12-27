import { PRACTICE_MESSAGES, type PracticeSession, type PracticeSessionWord } from "@vocab/contracts";
import { useEffect, useState, type ReactNode } from "react";
import { useParams } from "react-router";
import { useAuth } from "./AuthProvider.tsx";
import { getPracticeSession } from "./api.ts";
import { TranslationMeanings } from "./Translation.tsx";

// The practice page: one word of a session at a time, with nothing else on screen.

type State =
  | { kind: "loading" }
  | { kind: "not-found" }
  | { kind: "error"; message: string }
  | { kind: "ok"; session: PracticeSession };

/** `asking` until the user says whether they know the word; both other phases show its meaning. */
type Phase = "asking" | "judging" | "dont-know";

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

/** One word with its answer controls. Rendered with the word's id as key, so each word starts afresh. */
function PracticeWord({ word }: { word: PracticeSessionWord }): ReactNode {
  const [phase, setPhase] = useState<Phase>("asking");
  const [hinted, setHinted] = useState(false);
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
              onClick={() => {
                setPhase("judging");
              }}
            >
              Got it
            </button>
            {word.sentence !== null && !hinted && (
              <button
                type="button"
                style={buttonStyle("hint")}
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
              onClick={() => {
                setPhase("dont-know");
              }}
            >
              Don&apos;t know
            </button>
          </>
        )}
        {phase === "judging" && (
          <>
            <button type="button" style={buttonStyle("other")}>
              I was right
            </button>
            <button type="button" style={buttonStyle("other")}>
              I was wrong
            </button>
          </>
        )}
        {phase === "dont-know" && (
          <button type="button" style={buttonStyle("other")}>
            Next
          </button>
        )}
      </div>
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

  const session = state.kind === "ok" ? state.session : undefined;
  const index = session === undefined ? -1 : nextWordIndex(session.words);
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
          <PracticeWord key={word.wordId} word={word} />
          <p>
            <button type="button" style={buttonStyle("other")}>
              End Practice
            </button>
          </p>
        </>
      )}
    </main>
  );
}
