import type {
  AnswerPracticeWordRequest,
  AnswerPracticeWordResponse,
  PracticeAnswerResult,
  PracticeSessionState,
  PracticeSessionWord,
} from "@vocab/contracts";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { MarkedSentence } from "./MarkedSentence.tsx";
import { TranslationMeanings } from "./Translation.tsx";

// One word of a practice session: the progress with "End Practice", the card, and the card's buttons.

/** `asking` until the user says whether they know the word; both other phases show its meaning. */
type Phase = "asking" | "judging" | "dont-know";

/** Where saving the word's answer stands; `stored` is a saved "I don't know" that waits for "Next". */
type Save =
  | { kind: "idle" | "saving" | "failed" }
  | { kind: "stored"; response: AnswerPracticeWordResponse };

/** Where the request of "End Practice" stands. */
type End = "idle" | "ending" | "failed";

/**
 * Rendered with the word's id as key, so each word starts afresh. `books` are the names to show with
 * the answer, empty while there are none to show. `index` is the word's place in the session of
 * `total` words, from 0. `send` and `end` resolve to undefined when they failed; `onDone`
 * moves on from the word, and `onEnded` from the session.
 */
export function PracticeCard({
  word,
  books,
  index,
  total,
  send,
  onDone,
  end,
  onEnded,
}: {
  word: PracticeSessionWord;
  books: readonly string[];
  index: number;
  total: number;
  send: (answer: AnswerPracticeWordRequest) => Promise<AnswerPracticeWordResponse | undefined>;
  onDone: (response: AnswerPracticeWordResponse) => void;
  end: () => Promise<PracticeSessionState | undefined>;
  onEnded: (state: PracticeSessionState) => void;
}): ReactNode {
  const [phase, setPhase] = useState<Phase>("asking");
  const [sentenceShown, setSentenceShown] = useState(false);
  const [save, setSave] = useState<Save>({ kind: "idle" });
  // Apart from `save`, so an "I don't know" that is stored stays so when ending fails.
  const [ending, setEnding] = useState<End>("idle");
  // Unlike `Date.now()`, `performance.now()` does not jump when the device's clock changes.
  const shownAt = useRef(0);
  const answerMs = useRef(0);
  // Apart from `sentenceShown`: a sentence shown with the answer is no hint.
  const hintUsed = useRef(false);
  useEffect(() => {
    shownAt.current = performance.now();
  }, []);

  /** Fixes the word's time and whether its hint was used, which every later try to save the answer sends. */
  const stopAsking = () => {
    answerMs.current = Math.round(performance.now() - shownAt.current);
    hintUsed.current = sentenceShown;
  };

  /** Sends the answer. Once it is stored, the page moves on, or with `stay` waits for "Next". */
  const saveAnswer = async (result: PracticeAnswerResult, { stay }: { stay: boolean }) => {
    setSave({ kind: "saving" });
    setEnding("idle");
    const response = await send({
      wordId: word.wordId,
      hintUsed: hintUsed.current,
      result,
      answerMs: answerMs.current,
    });
    if (response === undefined) setSave({ kind: "failed" });
    else if (stay) setSave({ kind: "stored", response });
    else onDone(response);
  };

  const sayKnow = () => {
    stopAsking();
    setEnding("idle");
    setPhase("judging");
  };

  const sayDontKnow = () => {
    stopAsking();
    setPhase("dont-know");
    void saveAnswer("dont-know", { stay: true });
  };

  const goOn = () => {
    if (save.kind === "stored") onDone(save.response);
    else void saveAnswer("dont-know", { stay: false });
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
      <div className="practice-top">
        <p>{`${String(index + 1)} of ${String(total)}`}</p>
        <div className="bar" aria-hidden="true">
          <i style={{ width: `${String((index / total) * 100)}%` }} />
        </div>
        <button type="button" className="link" disabled={busy} onClick={() => void endPractice()}>
          End Practice
        </button>
      </div>
      <div className="practice-deck">
        {index < total - 1 && <div className="practice-next-card" aria-hidden="true" />}
        <article className={phase === "asking" ? "card practice-card" : "card practice-card practice-card-answer"}>
          <div className="practice-card-content">
            {phase !== "asking" && (
              <p className="practice-said">
                {phase === "judging" ? "You said you know it. Were you right?" : "You said you don't know it."}
              </p>
            )}
            <h1>{word.word}</h1>
            {phase !== "asking" && <TranslationMeanings word={word.word} translation={word.translation} />}
            {sentenceShown && word.sentence !== null && (
              <p className="practice-sentence">
                <MarkedSentence sentence={word.sentence} word={word.word} />
              </p>
            )}
            {phase !== "asking" && books.length > 0 && <p className="quiet">{`In ${books.join(" and ")}`}</p>}
          </div>
        </article>
      </div>
      {/* An arrow is decoration, in one element with its text, since a button lays out its children as a grid. */}
      <div className="practice-buttons">
        {word.sentence !== null && !sentenceShown && (
          <button
            type="button"
            className="btn practice-wide"
            disabled={busy}
            onClick={() => {
              setSentenceShown(true);
            }}
          >
            <span>
              <span aria-hidden="true">↓</span> Show the sentence
            </span>
          </button>
        )}
        {phase === "asking" && (
          <>
            <button type="button" className="btn dont" disabled={busy} onClick={sayDontKnow}>
              <span>
                <span aria-hidden="true">←</span> I don&apos;t know
              </span>
            </button>
            <button type="button" className="btn know" disabled={busy} onClick={sayKnow}>
              <span>
                I know <span aria-hidden="true">→</span>
              </span>
            </button>
          </>
        )}
        {phase === "judging" && (
          <>
            <button
              type="button"
              className="btn dont"
              disabled={busy}
              onClick={() => void saveAnswer("wrong", { stay: false })}
            >
              I was wrong
            </button>
            <button
              type="button"
              className="btn know"
              disabled={busy}
              onClick={() => void saveAnswer("right", { stay: false })}
            >
              I was right
            </button>
          </>
        )}
        {phase === "dont-know" && (
          <button type="button" className="btn main practice-wide" disabled={busy} onClick={goOn}>
            Next
          </button>
        )}
        {failed && (
          <p className="msg bad" role="alert">
            Saving failed. Try again.
          </p>
        )}
      </div>
    </>
  );
}
