import type { Migration } from "../migrate.ts";

// Accented Latin letters of the supported languages, mapped to their base ASCII letter.
const FROM = "áàâãäåāÁÀÂÃÄÅĀçćčÇĆČéèêëēěÉÈÊËĒĚíìîïīÍÌÎÏĪñńňÑŃŇóòôõöőøōÓÒÔÕÖŐØŌšśŠŚúùûüűūůÚÙÛÜŰŪŮýÿÝŸžźżŽŹŻłŁřŘďĎťŤ";
const TO = "aaaaaaaAAAAAAAcccCCCeeeeeeEEEEEEiiiiiIIIIInnnNNNooooooooOOOOOOOOssSSuuuuuuuUUUUUUUyyYYzzzZZZlLrRdDtT";

function build(): string {
  if (Array.from(FROM).length !== Array.from(TO).length) throw new Error("translate map lengths differ");
  // Capitals map to ASCII capitals above only to keep the table readable; lower() folds them.
  let expr = "coalesce(word, '')";
  const expanding: readonly (readonly [string, string])[] = [
    ["ß", "ss"],
    ["ẞ", "ss"],
    ["æ", "ae"],
    ["Æ", "ae"],
    ["œ", "oe"],
    ["Œ", "oe"],
  ];
  for (const [a, b] of expanding) {
    expr = `replace(${expr}, '${a}', '${b}')`;
  }
  expr = `translate(${expr}, '${FROM}', '${TO}')`;
  return `NULLIF(regexp_replace(lower(${expr}), '[^a-z0-9]', '', 'g'), '')`;
}

// One statement (the runner runs one per migration), so the three changes share a DO block.
export const indexTrajectoryWordsAndLookups: Migration = {
  id: "0007-index-trajectory-words-and-lookups",
  sql: `DO $migration$
BEGIN
  CREATE INDEX trajectory_lookups_word_idx ON app.trajectory_lookups (trajectory_id, word_kindle_id, looked_up_at DESC);
  CREATE INDEX trajectory_lookups_book_idx ON app.trajectory_lookups (trajectory_id, book_kindle_id);
  ALTER TABLE app.trajectory_words ADD COLUMN sort_word text GENERATED ALWAYS AS (${build()}) STORED;
END
$migration$`,
};
