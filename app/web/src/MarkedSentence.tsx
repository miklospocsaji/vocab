import type { ReactNode } from "react";

// A book sentence with its looked-up word marked.

/** What a word is made of. A combining accent belongs to the letter before it. */
const WORD_CHARACTER = String.raw`[\p{L}\p{M}\p{N}]`;

/** The first place where `word` stands whole in `sentence`, in any case, or null when there is none. */
function findWord(sentence: string, word: string): { start: number; end: number } | null {
  const literal = word.replaceAll(/[\\^$.*+?()[\]{}|/]/g, String.raw`\$&`);
  const match = new RegExp(`(?<!${WORD_CHARACTER})${literal}(?!${WORD_CHARACTER})`, "iu").exec(sentence);
  return match === null ? null : { start: match.index, end: match.index + match[0].length };
}

/**
 * The whole sentence, with one mark at most: none when it does not hold the word in this form, or when
 * the Kindle stored no word.
 */
export function MarkedSentence({ sentence, word }: { sentence: string; word: string | null }): ReactNode {
  const place = word === null || word === "" ? null : findWord(sentence, word);
  if (place === null) return sentence;
  return (
    <>
      {sentence.slice(0, place.start)}
      <mark>{sentence.slice(place.start, place.end)}</mark>
      {sentence.slice(place.end)}
    </>
  );
}
