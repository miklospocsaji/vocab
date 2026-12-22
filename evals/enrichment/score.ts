/**
 * Scores a trial run from the owner's ratings, and writes the expected answers to cases.json, the
 * start of the enrichment eval set (brief, section 1).
 *
 *   pnpm --filter @vocab/enrichment-evals score --run <run> --ratings <path to ratings.json>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { GRADES, Ratings, Results } from "./results.ts";

/** About the owner's whole vocab.db. */
const FULL_IMPORT_WORDS = 2000;

const { values } = parseArgs({ options: { run: { type: "string" }, ratings: { type: "string" } } });
if (values.run === undefined || values.ratings === undefined) throw new Error("usage: score --run <run> --ratings <path to ratings.json>");
const read = (path: string | URL): unknown => JSON.parse(readFileSync(path, "utf8"));
const results = Results.parse(read(new URL(`results/${values.run}/results.json`, import.meta.url)));
// pnpm runs the script in this folder; INIT_CWD is where the owner typed the command.
const ratings = Ratings.parse(read(resolve(process.env["INIT_CWD"] ?? ".", values.ratings)));
if (ratings.run !== results.run) throw new Error(`the ratings are of run ${ratings.run}, not ${results.run}`);

const answers = results.words.flatMap(({ word, answers: given }) => {
  const rated = ratings.words[word];
  return given.map((answer) => ({ ...answer, grade: rated?.grades[answer.label], best: rated?.best === answer.label }));
});

// One row per model, the most good answers first. A missing answer counts as wrong.
const rows = [...new Set(answers.map((answer) => answer.model))].map((model) => {
  const own = answers.filter((answer) => answer.model === model);
  const graded = own.filter((answer) => answer.translation === undefined || answer.grade !== undefined);
  const count = (grade: string) => graded.filter((answer) => (answer.translation === undefined ? "wrong" : answer.grade) === grade).length;
  const times = own.map((answer) => answer.ms).sort((x, y) => x - y);
  const costPerWord = own.reduce((sum, answer) => sum + answer.costUsd, 0) / own.length;
  return {
    Model: model,
    Graded: graded.length,
    Good: count("good"),
    Usable: count("usable"),
    Wrong: count("wrong"),
    "No answer": own.filter((answer) => answer.translation === undefined).length,
    Best: own.filter((answer) => answer.best).length,
    "Median time": `${((times[Math.floor(times.length / 2)] ?? 0) / 1000).toFixed(1)} s`,
    [`${String(FULL_IMPORT_WORDS)} words`]: `$${(costPerWord * FULL_IMPORT_WORDS).toFixed(2)}`,
  };
});
console.table(rows.sort((x, y) => y.Good - x.Good || y.Usable - x.Usable));
console.log(Object.entries(GRADES).map(([, text]) => text).join("\n"));

const lines = (value: string) => value.split("\n").map((line) => line.trim()).filter((line) => line !== "");
const cases = results.words.flatMap(({ word, sentences }) => {
  const rated = ratings.words[word];
  const meanings = lines(rated?.expectedMeanings ?? "");
  if (rated === undefined || meanings.length === 0) return [];
  return [{ word, meanings, sentences: sentences.map(({ text }, index) => ({ text, expected: rated.expectedInSentences[index]?.trim() ?? "" })) }];
});
if (cases.length === 0) console.log("\nNo expected meanings in the ratings, so cases.json is not written.");
else {
  writeFileSync(new URL("cases.json", import.meta.url), `${JSON.stringify(cases, null, 2)}\n`);
  console.log(`\nWrote ${String(cases.length)} cases to evals/enrichment/cases.json.`);
}
