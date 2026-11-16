import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { z } from 'zod';

const MAX_RESPONSE_BYTES = 65_536;
const functionCallSchema = z.object({
  id: z
    .string()
    .min(1)
    .max(128)
    .regex(/^[A-Za-z0-9_-]+$/),
  type: z.literal('function'),
  function: z.object({
    name: z
      .string()
      .min(1)
      .max(64)
      .regex(/^[A-Za-z0-9_]+$/),
    arguments: z.string().max(2_000),
  }),
});
const tokenCount = z.number().int().nonnegative().safe();
/** The longest model reply the client accepts. The answer verifier sizes its own input limit from it. */
export const MAX_MODEL_REPLY_CHARS = 12_000;
const responseSchema = z.object({
  // OpenRouter generation id: an opaque audit handle for exact cost reconciliation. A malformed id is dropped, never fatal.
  id: z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,128}$/)
    .optional()
    .catch(undefined),
  choices: z
    .array(
      z.object({
        // OpenRouter normalizes to tool_calls | stop | length | content_filter | error; the validation below
        // decides what each means, so an unfamiliar value is judged on its merits instead of failing the schema.
        finish_reason: z.string().max(40).nullable().optional(),
        message: z.object({
          role: z.literal('assistant'),
          content: z.string().max(MAX_MODEL_REPLY_CHARS).nullable().optional(),
          // Documented refusal field (finish_reason content_filter). Only its presence is used; the text is dropped.
          refusal: z.string().max(4_000).nullable().optional(),
          tool_calls: z.array(functionCallSchema).max(4).optional(),
        }),
      }),
    )
    .length(1),
  usage: z
    .object({
      prompt_tokens: tokenCount.optional(),
      completion_tokens: tokenCount.optional(),
      total_tokens: tokenCount.optional(),
      cost: z.number().finite().nonnegative().nullable().optional(),
    })
    .optional(),
});

export type OpenRouterToolCall = z.infer<typeof functionCallSchema>;
export type AiChatMessage =
  | { role: 'system' | 'user'; content: string }
  | {
      role: 'assistant';
      content: string | null;
      tool_calls?: OpenRouterToolCall[];
    }
  | { role: 'tool'; content: string; tool_call_id: string };

export interface AiToolDeclaration {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export type OpenRouterReply = {
  content: string | null;
  toolCalls: OpenRouterToolCall[];
  promptTokens: number | null;
  completionTokens: number | null;
  costUsd?: number | null;
  /** Opaque provider generation id (audit/reconciliation only). */
  providerId?: string | null;
  /** True when the provider explicitly refused (message.refusal / finish_reason content_filter); `content` is then null. */
  refused?: boolean;
  /** Closed vocabulary naming which documented refusal signal was accepted. */
  refusalSignal?: 'refusal_field' | 'content_filter' | 'refusal_and_content_filter';
};

export type LlmToolChoice = 'auto' | 'none' | 'required';
/**
 * Closed set of safe, typed outcomes. Provider-derived codes come from the HTTP status; the only body
 * signal is whether a 404 explicitly names the data-policy / ZDR filters. No vendor text is kept or surfaced.
 */
export type LlmErrorCode =
  | 'disabled'
  | 'not_configured'
  | 'invalid_configuration'
  | 'timeout'
  | 'network_error'
  | 'unauthorized'
  | 'insufficient_credit'
  | 'rate_limited'
  | 'provider_error'
  | 'invalid_request'
  | 'privacy_routing_unavailable'
  | 'endpoint_unavailable'
  | 'unexpected_status'
  | 'content_policy'
  | 'invalid_response';

/**
 * Why a response was rejected as `invalid_response`: a closed vocabulary that names the failed check only.
 * It never contains provider text, so it is safe to log and to return to administrators.
 */
export type InvalidResponseDetail =
  | 'no_body'
  | 'body_too_large'
  | 'body_not_json'
  | 'schema_mismatch'
  | 'empty_message'
  | 'finish_reason_error'
  | 'truncated'
  | 'refusal_with_tool_calls'
  | 'duplicate_tool_ids'
  | 'tool_not_allowed'
  | 'required_tool_missing'
  | 'finish_reason_mismatch';

const MAX_ERROR_BODY_BYTES = 4_096;

/**
 * Reads at most 4 KB of an error body in memory and returns only two booleans. The text is discarded;
 * vendors can echo prompts or PII. 404: does the message name the data policy / zero-data-retention filters?
 * 403: did OpenRouter tag the block as a content-policy decision or a model refusal (documented error_type)?
 */
async function errorSignals(
  response: Response,
): Promise<{ privacyPolicyNamed: boolean; contentPolicy: boolean }> {
  const none = { privacyPolicyNamed: false, contentPolicy: false };
  try {
    if (!response.body) return none;
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let length = 0;
    try {
      while (length <= MAX_ERROR_BODY_BYTES) {
        const chunk = await reader.read();
        if (chunk.done) break;
        length += chunk.value.byteLength;
        chunks.push(chunk.value);
      }
    } finally {
      await reader.cancel().catch(() => undefined);
    }
    if (length > MAX_ERROR_BODY_BYTES) return none; // truncated JSON is not parsed
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as {
      error?: { message?: unknown; metadata?: { error_type?: unknown } };
    } | null;
    const message = parsed?.error?.message;
    const errorType = parsed?.error?.metadata?.error_type;
    return {
      privacyPolicyNamed:
        response.status === 404 &&
        typeof message === 'string' &&
        /data policy|zero[- ]data[- ]retention|\bzdr\b/i.test(message),
      contentPolicy:
        response.status === 403 &&
        (errorType === 'refusal' || errorType === 'content_policy_violation'),
    };
  } catch {
    return none;
  }
}

/** Status-first classification; ambiguous statuses stay ambiguous rather than guessed. */
export function classifyProviderFailure(
  status: number,
  privacyPolicyNamed = false,
  contentPolicy = false,
): LlmErrorCode {
  // 403 is ambiguous: a permission/guardrail denial, or a documented content-policy decision (refusal).
  if (status === 403) return contentPolicy ? 'content_policy' : 'unauthorized';
  if (status === 401) return 'unauthorized';
  if (status === 402) return 'insufficient_credit';
  if (status === 429) return 'rate_limited';
  if (status === 408) return 'timeout';
  // 404 means "model or compatible endpoint not found"; only an explicit policy statement is a privacy-routing finding.
  if (status === 404)
    return privacyPolicyNamed
      ? 'privacy_routing_unavailable'
      : 'endpoint_unavailable';
  if (status === 400 || status === 412 || status === 413 || status === 422)
    return 'invalid_request';
  if (status >= 500 && status <= 599) return 'provider_error';
  return 'unexpected_status';
}

/** Safe outcomes: never retain vendor response bodies or request data. */
export class LlmTransportException extends ServiceUnavailableException {
  /**
   * `detail` names the failed validation (closed vocabulary). `providerId`/`usage` are the opaque generation id and
   * the numeric usage of a rejected response, so a billed-but-unusable round is still accounted for. Never text.
   */
  constructor(
    readonly code: LlmErrorCode,
    readonly detail: InvalidResponseDetail | null = null,
    evidence: {
      providerId?: string | null;
      usage?: { promptTokens: number; completionTokens: number; costUsd: number | null } | null;
    } = {},
  ) {
    super({ code, message: 'خدمة الذكاء الاصطناعي غير متاحة مؤقتًا' });
    this.providerId = evidence.providerId ?? null;
    this.usage = evidence.usage ?? null;
  }
  readonly providerId: string | null;
  readonly usage: {
    promptTokens: number;
    completionTokens: number;
    costUsd: number | null;
  } | null;
}

/** Leniently extracts only an id-shaped string and non-negative numbers from a payload that failed validation. */
function safeEvidence(raw: unknown): {
  providerId: string | null;
  usage: { promptTokens: number; completionTokens: number; costUsd: number | null } | null;
} {
  const body = (raw && typeof raw === 'object' ? raw : {}) as {
    id?: unknown;
    usage?: { prompt_tokens?: unknown; completion_tokens?: unknown; cost?: unknown };
  };
  const providerId =
    typeof body.id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(body.id)
      ? body.id
      : null;
  const count = (value: unknown) =>
    typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
      ? value
      : null;
  const prompt = count(body.usage?.prompt_tokens);
  const completion = count(body.usage?.completion_tokens);
  const cost = body.usage?.cost;
  return {
    providerId,
    usage:
      prompt !== null && completion !== null
        ? {
            promptTokens: prompt,
            completionTokens: completion,
            costUsd:
              typeof cost === 'number' && Number.isFinite(cost) && cost >= 0
                ? cost
                : null,
          }
        : null,
  };
}

/** Provider-neutral injection token; orchestration owns authorization and tools. */
export abstract class LlmClient {
  abstract complete(
    messages: readonly AiChatMessage[],
    tools: readonly AiToolDeclaration[],
    toolChoice?: LlmToolChoice,
    signal?: AbortSignal,
  ): Promise<OpenRouterReply>;
}

function boundedSetting(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
): number {
  const parsed = value === undefined ? fallback : value;
  if (
    typeof parsed !== 'number' ||
    !Number.isSafeInteger(parsed) ||
    parsed < min ||
    parsed > max
  ) {
    throw new LlmTransportException('invalid_configuration');
  }
  return parsed;
}

/** Bounds memory before JSON parsing, including chunked responses without a length header. */
async function readResponse(response: Response): Promise<unknown> {
  const advertisedLength = response.headers.get('content-length');
  if (advertisedLength && Number(advertisedLength) > MAX_RESPONSE_BYTES) {
    await response.body?.cancel();
    throw new LlmTransportException('invalid_response', 'body_too_large');
  }
  if (!response.body)
    throw new LlmTransportException('invalid_response', 'no_body');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      length += chunk.value.byteLength;
      if (length > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        throw new LlmTransportException('invalid_response', 'body_too_large');
      }
      chunks.push(chunk.value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new LlmTransportException('invalid_response', 'body_not_json');
  }
}

/** OpenRouter transport only. Never executes model-requested tools or retries. */
@Injectable()
export class OpenRouterClient extends LlmClient {
  constructor(private readonly config: ConfigService) {
    super();
  }

  async complete(
    messages: readonly AiChatMessage[],
    tools: readonly AiToolDeclaration[],
    toolChoice: LlmToolChoice = 'auto',
    signal?: AbortSignal,
  ): Promise<OpenRouterReply> {
    if (this.config.get<string>('AI_SUPPORT_MODE') !== 'test') {
      throw new LlmTransportException('disabled');
    }
    const key = this.config.get<string>('OPENROUTER_API_KEY');
    if (!key?.trim()) throw new LlmTransportException('not_configured');
    const model =
      this.config.get<string>('OPENROUTER_MODEL') ?? 'openai/gpt-4.1-mini';
    // Sandbox prices and capabilities are reviewed for this canonical slug only.
    if (model !== 'openai/gpt-4.1-mini')
      throw new LlmTransportException('invalid_configuration');
    const maxTokens = boundedSetting(
      this.config.get('AI_SUPPORT_MAX_COMPLETION_TOKENS'),
      500,
      16,
      2_000,
    );
    const timeoutMs = boundedSetting(
      this.config.get('AI_SUPPORT_REQUEST_TIMEOUT_MS'),
      15_000,
      1_000,
      30_000,
    );
    return this.request(messages, tools, toolChoice, {
      key, model, maxTokens, timeoutMs, title: 'ETRA AI Support (internal test)',
    }, signal);
  }

  learningEnabled() {
    return this.config.get<string>('LEARNING_AI_ENABLED') === 'true' &&
      Boolean(this.config.get<string>('LEARNING_AI_OPENROUTER_KEY')?.trim());
  }

  completeLearning(messages: readonly AiChatMessage[]) {
    const key = this.config.get<string>('LEARNING_AI_OPENROUTER_KEY')?.trim();
    if (!this.learningEnabled() || !key) throw new LlmTransportException('disabled');
    return this.request(messages, [], 'none', {
      key, model: 'openai/gpt-4.1-mini', maxTokens: 650, timeoutMs: 15_000, title: 'ETRA Lesson Tutor',
    });
  }

  private async request(
    messages: readonly AiChatMessage[],
    tools: readonly AiToolDeclaration[],
    toolChoice: LlmToolChoice,
    settings: { key: string; model: string; maxTokens: number; timeoutMs: number; title: string },
    signal?: AbortSignal,
  ): Promise<OpenRouterReply> {
    const { key, model, maxTokens, timeoutMs, title } = settings;
    if (signal?.aborted) throw new LlmTransportException('timeout');
    const controller = new AbortController();
    let rejectDeadline: (error: LlmTransportException) => void = () =>
      undefined;
    const deadline = new Promise<never>((_, reject) => {
      rejectDeadline = reject;
    });
    const abort = () => {
      controller.abort();
      rejectDeadline(new LlmTransportException('timeout'));
    };
    const timer = setTimeout(abort, timeoutMs);
    signal?.addEventListener('abort', abort, { once: true });
    try {
      const operation = async (): Promise<OpenRouterReply> => {
        const response = await fetch(
          'https://openrouter.ai/api/v1/chat/completions',
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${key}`,
              'Content-Type': 'application/json',
              'HTTP-Referer': 'https://etra.sa',
              'X-OpenRouter-Title': title,
            },
            body: JSON.stringify({
              model,
              stream: false,
              messages,
              tools: tools.length ? tools : undefined,
              tool_choice: tools.length ? toolChoice : undefined,
              max_tokens: maxTokens,
              temperature: 0.2,
              provider: {
                data_collection: 'deny',
                zdr: true,
                require_parameters: true,
              },
            }),
            signal: controller.signal,
            redirect: 'error',
          },
        );
        if (!response.ok) {
          // Only 403/404 bodies are inspected (bounded, in memory, two booleans out). Others are never read:
          // vendors can echo PII, credentials or prompts.
          const signals =
            response.status === 403 || response.status === 404
              ? await errorSignals(response)
              : { privacyPolicyNamed: false, contentPolicy: false };
          await response.body?.cancel().catch(() => undefined);
          throw new LlmTransportException(
            classifyProviderFailure(
              response.status,
              signals.privacyPolicyNamed,
              signals.contentPolicy,
            ),
          );
        }
        const raw = await readResponse(response);
        // A rejected response may still have been billed: keep only its id-shaped id and numeric usage.
        const evidence = safeEvidence(raw);
        const reject = (detail: InvalidResponseDetail): never => {
          throw new LlmTransportException('invalid_response', detail, evidence);
        };
        const parsed = responseSchema.safeParse(raw);
        if (!parsed.success) return reject('schema_mismatch');
        const choice = parsed.data.choices[0];
        if (!choice) return reject('schema_mismatch');
        const assistant = choice.message;
        const calls = assistant.tool_calls ?? [];
        const finish = choice.finish_reason ?? null;
        const hasContent = Boolean(assistant.content?.trim());
        const refused =
          Boolean(assistant.refusal?.trim()) || finish === 'content_filter';
        const usage = {
          promptTokens: parsed.data.usage?.prompt_tokens ?? null,
          completionTokens: parsed.data.usage?.completion_tokens ?? null,
          costUsd: parsed.data.usage?.cost ?? null,
          providerId: parsed.data.id ?? null,
        };
        if (finish === 'error') return reject('finish_reason_error');
        if (refused && calls.length > 0) return reject('refusal_with_tool_calls');
        // A documented provider refusal is a completed answer, not an error. Its text is never passed on:
        // the caller shows its own fixed, localized message, so a model cannot smuggle content through a refusal.
        if (refused)
          return {
            content: null,
            toolCalls: [],
            refused: true,
            // Which documented signal fired: lets an operator see the exact accepted path without any provider text.
            refusalSignal:
              assistant.refusal?.trim() && finish === 'content_filter'
                ? 'refusal_and_content_filter'
                : assistant.refusal?.trim()
                  ? 'refusal_field'
                  : 'content_filter',
            ...usage,
          };
        if (finish === 'length') return reject('truncated');
        if (!hasContent && !calls.length) return reject('empty_message');
        if (new Set(calls.map((call) => call.id)).size !== calls.length)
          return reject('duplicate_tool_ids');
        if (calls.length > 0 && (!tools.length || toolChoice === 'none'))
          return reject('tool_not_allowed');
        if (tools.length > 0 && toolChoice === 'required' && !calls.length)
          return reject('required_tool_missing');
        if (
          (finish === 'tool_calls' && !calls.length) ||
          (finish === 'stop' && calls.length > 0)
        )
          return reject('finish_reason_mismatch');
        return {
          content: assistant.content ?? null,
          toolCalls: calls,
          ...usage,
        };
      };
      return await Promise.race([operation(), deadline]);
    } catch (error) {
      if (controller.signal.aborted) throw new LlmTransportException('timeout');
      if (error instanceof LlmTransportException) throw error;
      // fetch() rejection (DNS, TLS, reset, or a refused redirect): no status is available.
      throw new LlmTransportException('network_error');
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
  }
}
