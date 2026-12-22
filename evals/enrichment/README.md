# Translation trial

Translates 50 words of the anonymised fixture into Hungarian with several cheap models on Amazon Bedrock, so that the owner can compare them and choose a model for translations. It is a tool for the owner, not part of the app. It calls a paid API, so it never runs in `pnpm check` or CI.

## The models

`models.ts` lists them with their prices: Claude Haiku 4.5, OpenAI's open-weight gpt-oss-120b and gpt-oss-20b, Qwen3 235B, Amazon Nova 2 Lite and Mistral's Pixtral Large. Each one runs in eu-central-1 or through an `eu.` inference profile, so the sentences are processed in EU regions only. Usage is billed to the `vocab` AWS account (100159507559); there is no other API key.

The account may call Pixtral Large once a minute, so a run leaves it out unless `--models` names it, and then 50 words take 50 minutes. The trial spaces its calls to the other models with low quotas by itself.

Bedrock doesn't let this account use Claude Haiku 5.5, Sonnet 5.5 or Sonnet 5 (21 December 2026). Claude Haiku 4.5 needs Anthropic's use-case form, which the account hasn't submitted; until it has, leave Haiku out with `--models`. The console may not show the form: `submit-anthropic-form.sh` asks for its answers and sends it with the AWS CLI. The other models need nothing.

## Steps

1. Try two words, then run all 50:

   ```bash
   AWS_PROFILE=vocab-app pnpm --filter @vocab/enrichment-evals trial --limit 2
   AWS_PROFILE=vocab-app pnpm --filter @vocab/enrichment-evals trial
   ```

   `--models gpt-oss-120b,qwen3-235b` runs only the models it names. Each run writes `results/<run>/`, which git ignores, and prints its cost.
2. Open the `review.html` it names in a browser. For each word, grade every answer good, usable or wrong, pick the best, and fill in the expected meanings: start from the best answer and correct it. The page doesn't say which model gave which answer, and its letters change from word to word; `results.json` has the key, so don't look at it before grading.
3. Download `ratings.json` from the page, then score it:

   ```bash
   pnpm --filter @vocab/enrichment-evals score --run <run> --ratings ~/Downloads/ratings.json
   ```

   It prints a table of the models, with their grades, how often each gave the best answer, its time and the cost of 2,000 words. It writes the words with expected meanings to `cases.json`, replacing the file. That is the start of the eval set in the brief; commit it.

Grading six answers per word takes a while. To save time, grade 15 or 20 words with every model first (`--limit 20`), then run all 50 with the two or three best.

## Results

The run of 22 December 2026, 20 words graded by the owner (`cases.json` holds their expected meanings):

| Model | Good | Usable | Wrong | No answer | Best | Median time | 2,000 words |
| --- | --- | --- | --- | --- | --- | --- | --- |
| gpt-oss-120b | 16 | 4 | 0 | 0 | 8 | 3.6 s | $1.83 |
| gpt-oss-20b | 15 | 2 | 2 | 0 | 2 | 14.1 s | $1.78 |
| qwen3-235b | 13 | 5 | 2 | 1 | 4 | 2.9 s | $0.79 |
| nova-2-lite | 10 | 4 | 5 | 1 | 2 | 1.3 s | $1.61 |

gpt-oss-120b is the choice for enrichment: no wrong answer and the best most often. Haiku 4.5 was not in this run.

## Files

- `models.ts`: the models, their Bedrock ids and prices
- `words.ts`: the 50 words, and why each is there
- `translate.ts`: the prompt, the answer's format and the Bedrock call, through the Converse API, which takes the same request for every model
- `trial.ts`: the run; the words' sentences come from `app/fixtures/vocab.db`
- `review.html`: the review page's template
- `results.ts`: the format of `results.json` and `ratings.json`
- `score.ts`: the scores and `cases.json`
- `submit-anthropic-form.sh`: sends Anthropic's use-case form for the account, once

The prices in `models.ts` are written by hand from the AWS Price List: check them when a model changes.
