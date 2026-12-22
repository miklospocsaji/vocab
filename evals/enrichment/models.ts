/**
 * The models the trial compares: cheap text models that Bedrock serves to this account inside the
 * EU, from eu-central-1 itself or through an `eu.` inference profile. Claude Haiku 5.5, Sonnet 5.5
 * and Sonnet 5 are refused to this account; OpenAI's GPT-5 and GPT-6 run only through `global.`
 * profiles, which may leave the EU.
 *
 * `input` and `output` are USD per million tokens in eu-central-1, from the AWS Price List API on
 * 21 December 2026 (Claude Haiku 4.5: Anthropic's price and Bedrock's 10% for EU routing).
 * `requestsPerMinute` is the account's quota in Service Quotas on the same day.
 */
export interface Model {
  /** A short name for the command line. */
  name: string;
  /** A Bedrock model id or inference profile. */
  id: string;
  input: number;
  output: number;
  /** The output limit, where the model's own is lower than the default. */
  maxTokens?: number;
  /** The account's Bedrock quota, where it is low enough to matter; the trial spaces its calls to stay within it. */
  requestsPerMinute?: number;
  /** Left out of a run unless `--models` names it. */
  onlyOnRequest?: true;
}

export const MODELS: readonly Model[] = [
  { name: "haiku-4.5", id: "eu.anthropic.claude-haiku-4-5-20251001-v1:0", input: 1.1, output: 5.5, requestsPerMinute: 10 },
  { name: "gpt-oss-120b", id: "openai.gpt-oss-120b-1:0", input: 0.2, output: 0.79 },
  { name: "gpt-oss-20b", id: "openai.gpt-oss-20b-1:0", input: 0.09, output: 0.4 },
  { name: "qwen3-235b", id: "qwen.qwen3-235b-a22b-2507-v1:0", input: 0.29, output: 1.16 },
  { name: "nova-2-lite", id: "eu.amazon.nova-2-lite-v1:0", input: 0.429, output: 3.597, requestsPerMinute: 20 },
  // One request a minute: 50 words take 50 minutes.
  { name: "pixtral-large", id: "eu.mistral.pixtral-large-2502-v1:0", input: 2, output: 6, requestsPerMinute: 1, onlyOnRequest: true },
];
