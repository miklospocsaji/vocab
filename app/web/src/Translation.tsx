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
  state,
  onTranslate,
}: {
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
      <ol style={{ paddingLeft: 24 }}>
        {state.translation.meanings.map((m, i) => (
          <li key={i} style={wrap}>
            {`${m.partOfSpeech} ${m.translations.join(", ")}${m.hint === null ? "" : ` (${m.hint})`}`}
          </li>
        ))}
      </ol>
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
