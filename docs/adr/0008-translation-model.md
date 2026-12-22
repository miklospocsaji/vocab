# 0008 Translation model

Status: accepted (2026-12-22, owner decision of that day, after the trial in `evals/enrichment/`)

## Context

Enrichment translates each word into the trajectory's own language. A word needs several meanings, from the most to the least common, and the meaning each of its book sentences uses. The brief named "one Claude call" for it.

The app already runs in its own AWS account (ADR 0006). A model reached through Amazon Bedrock needs no API key: the Lambda's IAM role is the credential, requests stay in the account's region, and the cost lands on the same AWS bill. In this account Claude Haiku 5.5, Sonnet 5.5 and Sonnet 5 are refused ("not available for this account"), and older Claude models need Anthropic's use-case form.

The trial of 22 December 2026 (`evals/enrichment/README.md`) translated 20 fixture words with four non-Anthropic Bedrock models, graded blind by the owner. `openai.gpt-oss-120b-1:0` gave 16 good and 4 usable answers and no wrong one, was the best answer most often, took a median 3.6 s per word, and costs about $1.83 for 2,000 words.

## Decision

- **The model is `openai.gpt-oss-120b-1:0` on Bedrock in eu-central-1**, in both `test` and `prod`, called with the Converse API (`@aws-sdk/client-bedrock-runtime`). It runs in the region itself: no cross-region inference profile.
- **The model is configuration, not code:** `environments.<env>.translationModel` in `infra/config.ts`. The base stack writes its ARN to the SSM parameter `/vocab/base/<env>/translation-model-arn`. The app stack reads it, grants the API `bedrock:InvokeModel` on exactly that ARN, and passes it to the code as the model id. ceh's template check allows the grant because the parameter is listed in its `target.yaml`.
- **Each stored translation records the model** that made it, with its tokens.
- **Any change of model or prompt is trialled first** with `evals/enrichment/` against `cases.json`, and must not lower the score (brief, "Enrichment pipeline").

## Alternatives

- **Claude on Bedrock (Haiku):** refused for the newer models in this account; Haiku 4.5 needs the use-case form and costs several times more per token.
- **The Anthropic API with a key:** a secret to store and rotate, and a second bill.
- **qwen3-235b:** less than half the price, but two wrong and one unusable answer in 20.
- **A dictionary API** (Wiktionary extracts, Azure Translator's dictionary lookup): no sense per sentence, and Wiktionary covered only about half of a fixture sample with a Hungarian translation.

## Consequences

- Changing the model needs a base deploy (by the owner), then an app deploy.
- Model output varies, so tests use a stand-in for the Bedrock client, and QA checks a translation's shape, not its words.
- Bedrock is billed per token in the app's account; a budget alarm there is worth having before bulk translation.
- Models are retired on Bedrock: a retired model fails every translation until the configuration names another.
