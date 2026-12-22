# Proposal

## Why

The trajectory page lists a user's words and their book sentences, but not what the words mean. This is the first part of the brief's "Enrichment pipeline": one word is translated when the user asks for it, stored, and shown with the sentence each meaning belongs to. The translation model was chosen on 22 December 2026 after the trial in `evals/enrichment/` (ADR 0008), so the prompt and answer format are ready to use. Translating a whole upload, and practice, come later and will reuse this.

## What Changes

- New `enrichment` behaviour in the API:
  - Asking for a translation of one word of the caller's trajectory calls the Bedrock model once, checks the answer and stores it.
  - Reading it back costs no model call. A second request for a word that already has a translation returns the stored one.
  - The model call starts from the trial's winning prompt and answer checks in `evals/enrichment/translate.ts`. At most the 10 newest sentences of the word go to the model, as data. The call times out after 20 seconds.
  - An answer that fails a check, a stop other than `end_turn`, a timeout or a refused call is a failed translation, and nothing is stored.
- A new migration adds a table holding one translation per trajectory word. Each row holds the lemma, the meanings, each sentence's meaning, the model's id, the time and the tokens in and out. Earlier migrations do not change.
- New contracts in `app/contracts` for the translation and the routes. Proposed routes: `GET` and `POST /trajectories/{id}/words/{wordId}/translation`, both behind the JWT authorizer. Another user's word, or an unknown one, gets 404.
- Infra: the API Lambda gets the model ARN from the environment's SSM parameter `/vocab/base/<env>/translation-model-arn` (`parameters.translationModelArn`). Its role may invoke that ARN and nothing else. No model id is written in code. No new AWS resource type and no new dependency.
- `trajectories` web app: an opened word gets a "Translate" button while it has no translation. While the call runs the button shows "Translating…". A failure shows "Translation failed. Try again.". The finished translation replaces the button without a reload. It shows the lemma when it differs from the word ("abhors → abhor") and the numbered meanings, most common first. Each sentence that was sent shows which meaning it uses and the word's translation there. Sentences that were not sent show no meaning, such as those added by a later upload. The page still fits a 390 × 844 touch screen.
- Tests never call Bedrock; they use a stand-in for the client.
- **Out of scope:**
  - Translating every word of an upload (S3 → SQS → Lambda).
  - Dictionary example sentences.
  - Grounding with Wiktionary or Tatoeba.
  - Translating a word again, or editing a translation.
  - Practice.
  - Language pairs other than English → Hungarian, which is the only pair tried. The behaviour is written for the trajectory's own language, but only that pair is tested.
  - `evals/` does not change.

## Capabilities

### New Capabilities

- `enrichment`: translating a trajectory word with the Bedrock model, checking and storing the answer, the translation API and its access rules. The capability is listed in `openspec/config.yaml` and the brief, but has no spec yet, so this delta creates it. The issue places the API, the table and the stored translation here.

### Modified Capabilities

- `trajectories`: the trajectory page's opened word gains the "Translate" button, its states and the translation display, and the phone layout covers them. The issue places the button and its display here. The existing requirements stay as they are, so the behaviour is added as new requirements.

## Impact

- `app/api`: new handler(s) for the translation routes, a Bedrock Converse call via `@aws-sdk/client-bedrock-runtime` (already a dependency), a new migration, and tests that use a stand-in client.
- `app/contracts`: translation and route contracts.
- `app/web`: the trajectory page's opened word (button, states, display).
- `infra/src/app/**`, `infra/test/**`:
  - the new routes with the JWT authorizer;
  - the SSM-sourced model ARN in the Lambda environment;
  - a Bedrock invoke permission scoped to that ARN only;
  - a Lambda timeout above the 20-second model timeout and within the HTTP API's 30-second limit.
- Cost: each translation is a paid Bedrock call. The tokens are stored for every translation.
- Complexity is **large**: two capabilities change, and the change adds a schema, contracts and a new IAM permission to an external paid service.
