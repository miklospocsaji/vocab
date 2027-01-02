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
import { useArrowKeys } from "./useArrowKeys.ts";
import { SWIPE_SIDEWAYS, useCardSwipe } from "./useCardSwipe.ts";

// One word of a practice session: the progress with "End Practice", the card, and the card's buttons.

/** `asking` until the user says whether they know the word; both other phases show its meaning. */
type Phase = "asking" | "judging" | "dont-know";

const NEXT = { name: "Next", look: "next" };

/** The button that each side stands for, for a swipe and for an arrow key; `look` is its colour on the card. */
const SIDES = {
  asking: { left: { name: "I don't know", look: "dont" }, right: { name: "I know", look: "know" } },
  judging: { left: { name: "I was wrong", look: "dont" }, right: { name: "I was right", look: "know" } },
  "dont-know": { left: NEXT, right: NEXT },
};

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
  // The card was swiped to leave its word, and is gone until the next word is there or saving fails.
  const [swipedAway, setSwipedAway] = useState(false);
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
    if (response === undefined) {
      setSave({ kind: "failed" });
      setSwipedAway(false);
    } else if (stay) setSave({ kind: "stored", response });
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

  const sayWrong = () => {
    void saveAnswer("wrong", { stay: false });
  };

  const sayRight = () => {
    void saveAnswer("right", { stay: false });
  };

  const goOn = () => {
    if (save.kind === "stored") onDone(save.response);
    else void saveAnswer("dont-know", { stay: false });
  };

  const showSentence = () => {
    setSentenceShown(true);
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
  const sentenceOffered = word.sentence !== null && !sentenceShown;

  // What the buttons of `SIDES` do.
  const sides = {
    asking: { left: sayDontKnow, right: sayKnow },
    judging: { left: sayWrong, right: sayRight },
    "dont-know": { left: goOn, right: goOn },
  }[phase];
  // A swipe does what the button does, and nothing when there is no such button to press.
  const { scroller, dragging, offset, side, handlers } = useCardSwipe({
    step: busy ? undefined : phase,
    onSwipe: (direction) => {
      if (direction !== "up") {
        // With the answer, either side leaves the word; while it is asked, its meaning comes next.
        setSwipedAway(phase !== "asking");
        sides[direction]();
      } else if (sentenceOffered) showSentence();
    },
  });
  // So does an arrow key.
  useArrowKeys(busy ? {} : { ...sides, up: sentenceOffered ? showSentence : undefined });
  const named = side === undefined ? undefined : SIDES[phase][side];
  // Up and down, the card follows only part of the way, so that it covers neither the progress nor its buttons.
  const moved = `translate(${String(offset.x)}px, ${String(offset.y / 3)}px) rotate(${String(offset.x / 24)}deg)`;
  const cardClass = `card practice-card${phase === "asking" ? "" : " practice-card-answer"}${dragging ? " practice-card-dragged" : ""}`;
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
        {!swipedAway && (
          <article className={cardClass} style={dragging ? { transform: moved } : undefined} {...handlers}>
            {/* The button that letting go here would press, clearer the nearer the card is to where it counts. */}
            {side !== undefined && named !== undefined && (
              <span
                className={`practice-swipe practice-swipe-${side} practice-swipe-${named.look}`}
                style={{ opacity: Math.min(1, Math.abs(offset.x) / SWIPE_SIDEWAYS) }}
                aria-hidden="true"
              >
                {named.name}
              </span>
            )}
            {/* Another element for the answer, so that it starts at its top after a sentence that was scrolled. */}
            <div key={phase === "asking" ? "asking" : "answer"} ref={scroller} className="practice-card-content">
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
        )}
      </div>
      {/* An arrow is decoration, in one element with its text, since a button lays out its children as a grid. */}
      <div className="practice-buttons">
        {sentenceOffered && (
          <button type="button" className="btn practice-wide" disabled={busy} onClick={showSentence}>
            <span>
              <span aria-hidden="true">↑</span> Show the sentence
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
            <button type="button" className="btn dont" disabled={busy} onClick={sayWrong}>
              I was wrong
            </button>
            <button type="button" className="btn know" disabled={busy} onClick={sayRight}>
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
