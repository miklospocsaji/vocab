/**
 * The translation trial: translates words.ts with each model of models.ts through Bedrock, and
 * writes a page on which the owner grades the answers without knowing which model gave them. See
 * README.md.
 *
 *   AWS_PROFILE=vocab-app pnpm --filter @vocab/enrichment-evals trial [--limit <n>] [--models <name>,<name>]
 *
 * It calls a paid API, so it is never part of `pnpm check` or CI.
 */
import { randomInt } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { parseArgs } from "node:util";
import { BedrockRuntimeClient } from "@aws-sdk/client-bedrock-runtime";
import { setTimeout as sleep } from "node:timers/promises";
import { MODELS, type Model } from "./models.ts";
import { GRADES, LABELS, type Results } from "./results.ts";
import { translate, type Answer } from "./translate.ts";
import { WORDS } from "./words.ts";

const REGION = "eu-central-1";
/** Words translated at the same time, each by every model. */
const PARALLEL = 4;
/** Enough to show whether sentences are told apart. */
const MAX_SENTENCES = 3;

type TrialWord = Results["words"][number];

const { values } = parseArgs({ options: { limit: { type: "string" }, models: { type: "string" } } });
const limit = values.limit === undefined ? WORDS.length : Number(values.limit);
if (!Number.isInteger(limit) || limit < 1) throw new Error("--limit must be a whole number of at least 1");
const names = values.models?.split(",").map((name) => name.trim()) ?? MODELS.filter((model) => model.onlyOnRequest === undefined).map((model) => model.name);
const models = names.map((name) => {
  const model = MODELS.find((known) => known.name === name);
  if (model === undefined) throw new Error(`no model is called ${name}; models.ts has ${MODELS.map((known) => known.name).join(", ")}`);
  return model;
});
if (models.length > LABELS.length) throw new Error(`at most ${String(LABELS.length)} models at once`);

const client = new BedrockRuntimeClient({ region: REGION, maxAttempts: 5 });
/** When each model may next be called, for those with a low quota. */
const nextCall = new Map<string, number>();
const words = readWords(WORDS.slice(0, limit));
const [first, ...rest] = words;
if (first === undefined) throw new Error("words.ts lists no word");

// The first word goes alone, so that a model this account can't use stops the run after one word.
const done: TrialWord[] = [await translateWord(first, true)];
for (let start = 0; start < rest.length; start += PARALLEL) {
  done.push(...(await Promise.all(rest.slice(start, start + PARALLEL).map((word) => translateWord(word, false)))));
  console.log(`${String(done.length)} of ${String(words.length)} words`);
}

const run = new Date().toISOString().slice(0, 19).replaceAll(":", "-");
const folder = new URL(`results/${run}/`, import.meta.url);
mkdirSync(folder, { recursive: true });
const results: Results = { run, words: done };
writeFileSync(new URL("results.json", folder), `${JSON.stringify(results, null, 2)}\n`);
writeFileSync(new URL("review.html", folder), reviewPage(results));

for (const { word, answers } of done) for (const { model, problem } of answers) if (problem !== undefined) console.log(`No answer: ${word}, ${model}: ${problem}`);
const cost = done.flatMap((word) => word.answers).reduce((sum, answer) => sum + answer.costUsd, 0);
console.log(`Run ${run}. Cost: about $${cost.toFixed(3)}\nGrade the answers in a browser: ${new URL("review.html", folder).pathname}`);

/** Each word with its sentences from the fixture; refuses a word the fixture doesn't have. */
function readWords(list: readonly string[]): Omit<TrialWord, "answers">[] {
  const db = new DatabaseSync(new URL("../../app/fixtures/vocab.db", import.meta.url), { readOnly: true });
  try {
    const query = db.prepare(`
      SELECT l.usage AS text, max(b.title) AS book
      FROM WORDS w JOIN LOOKUPS l ON l.word_key = w.id JOIN BOOK_INFO b ON b.id = l.book_key
      WHERE w.word = ? AND trim(l.usage) <> ''
      GROUP BY l.usage ORDER BY min(l.timestamp) LIMIT ?`);
    return list.map((word) => {
      const sentences = query.all(word, MAX_SENTENCES).map((row) => ({ text: String(row["text"]).trim(), book: String(row["book"]) }));
      if (sentences.length === 0) throw new Error(`app/fixtures/vocab.db has no sentence for "${word}"`);
      return { word, sentences };
    });
  } finally {
    db.close();
  }
}

async function translateWord(entry: Omit<TrialWord, "answers">, stopOnError: boolean): Promise<TrialWord> {
  const sentences = entry.sentences.map((sentence) => sentence.text);
  const labels = shuffled(LABELS.slice(0, models.length));
  const answers = await Promise.all(
    models.map(async (model, index) => {
      let answer: Answer;
      try {
        await slot(model);
        answer = await translate(client, model, entry.word, sentences);
      } catch (error) {
        if (stopOnError) throw new Error(`${model.name} (${model.id}) refused the first word; nothing was written. Leave it out with --models.`, { cause: error });
        answer = { problem: error instanceof Error ? `${error.name}: ${error.message}` : String(error), inputTokens: 0, outputTokens: 0, ms: 0 };
      }
      const label = labels[index] ?? "?";
      return { label, model: model.name, ...answer, costUsd: (answer.inputTokens * model.input + answer.outputTokens * model.output) / 1_000_000 };
    }),
  );
  return { ...entry, answers: answers.sort((a, b) => a.label.localeCompare(b.label)) };
}

/** Waits until the model's quota allows another call, and books that call. */
async function slot(model: Model): Promise<void> {
  if (model.requestsPerMinute === undefined) return;
  const at = Math.max(Date.now(), nextCall.get(model.name) ?? 0);
  nextCall.set(model.name, at + 60_000 / model.requestsPerMinute);
  await sleep(at - Date.now());
}

/** The labels in a random order, so that no label stands for a model. */
function shuffled(labels: string[]): string[] {
  for (let i = labels.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [labels[i], labels[j]] = [labels[j] ?? "", labels[i] ?? ""];
  }
  return labels;
}

/** review.html with the answers in it, but no model, cost or time, which would give the model away. */
function reviewPage({ run: id, words: graded }: Results): string {
  const data = {
    run: id,
    grades: GRADES,
    words: graded.map(({ word, sentences, answers }) => ({ word, sentences, answers: answers.map(({ label, translation }) => ({ label, translation })) })),
  };
  const json = JSON.stringify(data).replaceAll("<", "\\u003c");
  return readFileSync(new URL("review.html", import.meta.url), "utf8").replace("/*DATA*/ null", () => json);
}
