# Proposal

## Why

The trajectory page lists a user's words and their book sentences, but not what the words mean. This is the first part of the brief's "Enrichment pipeline": one word is translated when the user asks for it, stored, and shown with the sentence each meaning belongs to. The translation model was chosen on 22 December 2026 after the trial in `evals/enrichment/` (ADR 0008), so the prompt and answer format are ready to use. Translating a whole upload, and practice, come later and will reuse this.

## What Changes

- New `enrichment` behaviour in the API:
  - Asking for a translation of one word of the caller's trajectory calls the Bedrock model once, checks the answer and stores it.
  - Reading it back costs no model call. A second request for a word that already has a translation returns the stored one.
  - The model call starts from the trial's winning prompt and answer checks in `evals/enrichment/translate.ts`. At most the 10 newest sentences of the word go to the model, as data. The call times out after 20 seconds.
  - An answer that fails a check, a stop other than `end_turn`, a timeout or a refused call is a failed translation, and nothing is stored. The owner asked for the best-suited 5xx: a timeout answers 504 Gateway Timeout; a bad answer, a wrong stop or a refused call answers 502 Bad Gateway, since the fault lies with the upstream model.
  - Every meaning may carry a short hint (owner decision); the hint is optional on each meaning.
  - Any supported language pair is translated into the trajectory's own language; no pair is refused (owner decision: if `en` → `hu` works, the others are assumed to work).
  - Two simultaneous requests for the same word store one translation. The owner left the losing request's answer to whichever is simpler to build: the stored translation or 409 Conflict with a message. The spec accepts either.
- A new migration adds a table holding one translation per trajectory word. Each row holds the lemma, the meanings, each sentence's meaning, the model's id, the time and the tokens in and out. Earlier migrations do not change.
- New contracts in `app/contracts` for the translation and the routes. The routes, accepted by the owner, are `GET` and `POST /trajectories/{id}/words/{wordId}/translation`, both behind the JWT authorizer. Another user's word, or an unknown one, gets 404.
- Infra: the routes are served by the existing API Lambda, with no new Lambda (owner decision). It gets the model ARN from the environment's SSM parameter `/vocab/base/<env>/translation-model-arn` (`parameters.translationModelArn`), and its role may invoke that ARN and nothing else. Its current 30-second timeout already lies above the 20-second model timeout and within the HTTP API's limit; the other routes sharing the Bedrock permission and that timeout is accepted by the owner. No model id is written in code. No new AWS resource type and no new dependency.
- `trajectories` web app: an opened word gets a "Translate" button while it has no translation. While the call runs the button shows "Translating…". A failure shows "Translation failed. Try again.". The finished translation replaces the button without a reload. It shows the lemma when it differs from the word ignoring case ("abhors → abhor"; "Colon" with the lemma "colon" shows no arrow, per the owner) and the numbered meanings, most common first, each with its hint when it has one. Each sentence that was sent shows which meaning it uses and the word's translation there. Sentences that were not sent show no meaning, such as those added by a later upload. The page still fits a 390 × 844 touch screen.
- Tests never call Bedrock; they use a stand-in for the client. The fixture expectations with the real model ("propulsion", "Colon") are checked by the owner as a manual acceptance on the test environment, not by an automated live test.
- **Out of scope:**
  - Translating every word of an upload (S3 → SQS → Lambda).
  - Dictionary example sentences.
  - Grounding with Wiktionary or Tatoeba.
  - Translating a word again, or editing a translation.
  - Practice.
  - Trying language pairs other than English → Hungarian against the real model. Other pairs are accepted, not refused, and tested only with the stand-in client.
  - A new Lambda for translation.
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
  - the SSM-sourced model ARN in the existing API Lambda's environment;
  - a Bedrock invoke permission on that Lambda, scoped to that ARN only;
  - the existing 30-second Lambda timeout, kept above the 20-second model timeout and within the HTTP API's 30-second limit.
- Acceptance: a manual check by the owner on the test environment with the real model.
- Cost: each translation is a paid Bedrock call. The tokens are stored for every translation.
- Complexity is **large**: two capabilities change, and the change adds a schema, contracts and a new IAM permission to an external paid service.
