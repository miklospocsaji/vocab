import { BedrockRuntimeClient, ConverseCommand } from "@aws-sdk/client-bedrock-runtime";
import type { ContentBlock, ConverseCommandOutput } from "@aws-sdk/client-bedrock-runtime";
import { TRANSLATION_TIMEOUT_MS } from "@vocab/contracts";
import type { Language } from "@vocab/contracts";
import { checkAnswer, systemPrompt, userPrompt } from "./prompt.ts";
import type { ModelAnswer } from "./prompt.ts";

/** Reasoning counts towards it, so it is far above what an answer needs. */
const MAX_TOKENS = 6000;

/** The stand-in seam: `BedrockRuntimeClient` satisfies it, and tests pass a fake. */
export interface ConverseClient {
  send(command: ConverseCommand, options?: { abortSignal?: AbortSignal }): Promise<ConverseCommandOutput>;
}

/** `throttled`: the model refused the call because of its rate limit, so a later call may succeed. */
export type TranslateFailure = { kind: "timeout" } | { kind: "throttled" } | { kind: "failed"; problem: string };

export type TranslateSuccess = { answer: ModelAnswer; inputTokens: number; outputTokens: number };

const TIMED_OUT = Symbol("timed out");

export async function callModel(
  client: ConverseClient,
  modelArn: string,
  foreign: Language,
  own: Language,
  word: string,
  sentences: readonly string[],
  timeoutMs: number = TRANSLATION_TIMEOUT_MS,
): Promise<TranslateSuccess | TranslateFailure> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<typeof TIMED_OUT>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(TIMED_OUT);
    }, timeoutMs);
  });
  const command = new ConverseCommand({
    modelId: modelArn,
    system: [{ text: systemPrompt(foreign, own) }],
    messages: [{ role: "user", content: [{ text: userPrompt(word, sentences) }] }],
    inferenceConfig: { maxTokens: MAX_TOKENS },
  });
  try {
    const sending = client.send(command, { abortSignal: controller.signal });
    sending.catch(() => undefined);
    const response = await Promise.race([sending, timeout]);
    if (response === TIMED_OUT) return { kind: "timeout" };
    const inputTokens = response.usage?.inputTokens ?? 0;
    const outputTokens = response.usage?.outputTokens ?? 0;
    if (response.stopReason !== "end_turn") {
      const problem = `stopped with ${response.stopReason ?? "no reason"}`;
      console.error(JSON.stringify({ translation: "failed", problem, inputTokens, outputTokens }));
      return { kind: "failed", problem };
    }
    const reply = (response.output?.message?.content ?? []).map((block: ContentBlock) => block.text ?? "").join("");
    const answer = checkAnswer(reply, sentences.length);
    if (typeof answer === "string") {
      console.error(JSON.stringify({ translation: "failed", problem: answer, inputTokens, outputTokens }));
      return { kind: "failed", problem: answer };
    }
    return { answer, inputTokens, outputTokens };
  } catch (error) {
    if (controller.signal.aborted) return { kind: "timeout" };
    const problem = error instanceof Error ? error.message : String(error);
    console.error(JSON.stringify({ translation: "refused", problem }));
    if (error instanceof Error && error.name === "ThrottlingException") return { kind: "throttled" };
    return { kind: "failed", problem };
  } finally {
    clearTimeout(timer);
  }
}

let bedrock: BedrockRuntimeClient | undefined;

/** Built lazily, once per container, so the browse routes never pay for it. */
export function createBedrockClient(): BedrockRuntimeClient {
  bedrock ??= new BedrockRuntimeClient({ region: "eu-central-1" });
  return bedrock;
}
