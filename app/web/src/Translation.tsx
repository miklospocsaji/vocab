import type { WordTranslation } from "@vocab/contracts";
import type { ReactNode } from "react";

export type TranslationState =
  | { kind: "loading" }
  | { kind: "none" }
  | { kind: "translating" }
  | { kind: "failed" }
  | { kind: "done"; translation: WordTranslation };

const wrap = { overflowWrap: "anywhere" } as const;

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
  if (state.kind === "translating") {
    return (
      <p>
        <button type="button" disabled style={{ minHeight: 44 }}>
          Translating…
        </button>
      </p>
    );
  }
  if (state.kind === "done") {
    return (
      <div style={wrap}>
        {word !== null && word.toLowerCase() !== state.translation.lemma.toLowerCase() && (
          <p>{`${word} → ${state.translation.lemma}`}</p>
        )}
        <ol style={{ paddingLeft: 0, listStyle: "none" }}>
          {state.translation.meanings.map((m, i) => (
            <li key={i} style={wrap}>
              {`${String(i + 1)}. ${m.partOfSpeech} ${m.translations.join(", ")}${m.hint === null ? "" : ` (${m.hint})`}`}
            </li>
          ))}
        </ol>
      </div>
    );
  }
  return (
    <p>
      {state.kind === "failed" && <span role="alert">Translation failed. Try again.</span>}{" "}
      <button type="button" style={{ minHeight: 44 }} onClick={onTranslate}>
        Translate
      </button>
    </p>
  );
}
