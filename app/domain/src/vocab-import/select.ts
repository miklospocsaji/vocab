import type { SelectVocabForLanguage, VocabSelection } from "../../../contracts/src/index.ts";

export const selectVocabForLanguage: SelectVocabForLanguage = (
  _parsed,
  _foreignLanguage,
): VocabSelection => {
  throw new Error("not implemented");
};
