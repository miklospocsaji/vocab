import type { WordTranslation } from "@vocab/contracts";
import type { ReactNode } from "react";

/** Where a translation request stands: not sent, not answered yet, or failed. */
type RequestState = "idle" | "translating" | "failed";

export type TranslationState =
  | { kind: "loading" }
  | { kind: "none" }
  | { kind: "translating" }
  | { kind: "failed" }
  /** `again` is the state of "Translate again"; the translation stays shown meanwhile. */
  | { kind: "done"; translation: WordTranslation; again: RequestState };

const wrap = { overflowWrap: "anywhere" } as const;

function TranslateButton({
  label,
  request,
  onTranslate,
}: {
  label: string;
  request: RequestState;
  onTranslate: () => void;
}): ReactNode {
  if (request === "translating") {
    return (
      <p>
        <button type="button" disabled style={{ minHeight: 44 }}>
          Translating…
        </button>
      </p>
    );
  }
  return (
    <p>
      {request === "failed" && <span role="alert">Translation failed. Try again.</span>}{" "}
      <button type="button" style={{ minHeight: 44 }} onClick={onTranslate}>
        {label}
      </button>
    </p>
  );
}

/** The word's lemma, when it differs from the word, and its numbered meanings. */
export function TranslationMeanings({
  word,
  translation,
}: {
  word: string | null;
  translation: Pick<WordTranslation, "lemma" | "meanings">;
}): ReactNode {
  return (
    <>
      {word !== null && word.toLowerCase() !== translation.lemma.toLowerCase() && (
        <p style={wrap}>{`${word} → ${translation.lemma}`}</p>
      )}
      <ol style={{ paddingLeft: 0, listStyle: "none" }}>
        {translation.meanings.map((m, i) => (
          <li key={i} style={wrap}>
            {`${String(i + 1)}. ${m.partOfSpeech} ${m.translations.join(", ")}${m.hint === null ? "" : ` (${m.hint})`}`}
          </li>
        ))}
      </ol>
    </>
  );
}

export function TranslationPanel({
  word,
  state,
  onTranslate,
}: {
  word: string | null;
  state: TranslationState;
  onTranslate: () => void;
}): ReactNode {
  if (state.kind === "loading") return null;
  if (state.kind === "done") {
    return (
      <div style={wrap}>
        <TranslationMeanings word={word} translation={state.translation} />
        <TranslateButton label="Translate again" request={state.again} onTranslate={onTranslate} />
      </div>
    );
  }
  return (
    <TranslateButton label="Translate" request={state.kind === "none" ? "idle" : state.kind} onTranslate={onTranslate} />
  );
}
