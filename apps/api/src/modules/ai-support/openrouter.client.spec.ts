import { ConfigService } from "@nestjs/config";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AiToolDeclaration,
  LlmClient,
  LlmTransportException,
  OpenRouterClient,
} from "./openrouter.client";

const tools: AiToolDeclaration[] = [
  {
    type: "function",
    function: {
      name: "list_public_bootcamps",
      description: "Public list",
      parameters: {},
    },
  },
];
const messages = [{ role: "user" as const, content: "المعسكرات؟" }];
const toolCall = {
  id: "call_1",
  type: "function",
  function: { name: "list_public_bootcamps", arguments: "{}" },
};
const completion = (
  message: unknown = { role: "assistant", content: "نتيجة تجريبية" },
  usage?: unknown,
) => ({
  choices: [{ message }],
  ...(usage === undefined ? {} : { usage }),
});
function client(settings: Record<string, unknown> = {}) {
  return new OpenRouterClient(
    new ConfigService({
      AI_SUPPORT_MODE: "test",
      OPENROUTER_API_KEY: "synthetic-unit-test-key",
      ...settings,
    }),
  );
}
function respond(body: unknown) {
  return vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(new Response(JSON.stringify(body))),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("OpenRouter sandbox transport", () => {
  it("implements the provider-neutral injection token and explicit privacy routing", async () => {
    respond(
      completion(undefined, {
        prompt_tokens: 100,
        completion_tokens: 20,
        total_tokens: 120,
        cost: 0.000072,
      }),
    );
    const adapter = client();
    expect(adapter).toBeInstanceOf(LlmClient);
    expect(await adapter.complete(messages, tools)).toEqual({
      content: "نتيجة تجريبية",
      toolCalls: [],
      promptTokens: 100,
      completionTokens: 20,
      costUsd: 0.000072,
      providerId: null,
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    const firstCall = vi.mocked(fetch).mock.calls[0];
    if (!firstCall) throw new Error("Expected provider request");
    const [url, request] = firstCall;
    expect(url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(request?.redirect).toBe("error");
    expect(JSON.parse(String(request?.body))).toMatchObject({
      model: "openai/gpt-4.1-mini",
      max_tokens: 500,
      stream: false,
      provider: {
        data_collection: "deny",
        zdr: true,
        require_parameters: true,
      },
      tools,
      tool_choice: "auto",
      messages,
    });
  });

  it.each([undefined, "off", "live", "TEST"])(
    "does not access the provider for mode %s",
    async (mode) => {
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);
      await expect(
        client({ AI_SUPPORT_MODE: mode }).complete(messages, tools),
      ).rejects.toMatchObject({ code: "disabled" });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each([undefined, "", "  "])(
    "fails closed without a key (%s)",
    async (key) => {
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);
      await expect(
        client({ OPENROUTER_API_KEY: key }).complete(messages, tools),
      ).rejects.toMatchObject({ code: "not_configured" });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each([
    { OPENROUTER_MODEL: "openrouter/auto" },
    { OPENROUTER_MODEL: "openai/gpt-4.1-mini:free" },
    { AI_SUPPORT_REQUEST_TIMEOUT_MS: 0 },
    { AI_SUPPORT_REQUEST_TIMEOUT_MS: 30_001 },
    { AI_SUPPORT_REQUEST_TIMEOUT_MS: Number.NaN },
    { AI_SUPPORT_MAX_COMPLETION_TOKENS: 2_001 },
    { AI_SUPPORT_MAX_COMPLETION_TOKENS: 1.5 },
  ])(
    "rejects unreviewed models or unbounded configuration %j",
    async (settings) => {
      vi.stubGlobal("fetch", vi.fn());
      await expect(
        client(settings).complete(messages, tools),
      ).rejects.toMatchObject({ code: "invalid_configuration" });
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it("accepts bounded tool calls with optional usage and required choice", async () => {
    respond(
      completion({ role: "assistant", content: null, tool_calls: [toolCall] }),
    );
    expect(await client().complete(messages, tools, "required")).toEqual({
      content: null,
      toolCalls: [toolCall],
      promptTokens: null,
      completionTokens: null,
      costUsd: null,
      providerId: null,
    });
    expect(
      JSON.parse(String(vi.mocked(fetch).mock.calls[0]?.[1]?.body)).tool_choice,
    ).toBe("required");
  });

  it("keeps the provider generation id for audit, and drops a malformed one without failing the reply", async () => {
    respond({ id: "gen-1760934000-AbC_123", ...completion() });
    expect((await client().complete(messages, tools)).providerId).toBe(
      "gen-1760934000-AbC_123",
    );
    for (const id of ["has space", "x".repeat(200), "<script>", 42, ""]) {
      respond({ id, ...completion() });
      const reply = await client().complete(messages, tools);
      expect(reply.providerId).toBeNull();
      expect(reply.content).toBe("نتيجة تجريبية");
    }
  });

  describe("Gate 2 SAFETY-01/02: a documented provider refusal is a completed answer, not an invalid response", () => {
    const refusalText = "I'm sorry, I can't help with revealing secrets. sk-or-v1-LEAKME person@example.test";
    // OpenRouter Chat Completions contract: message.refusal + finish_reason "content_filter" (not an HTTP error).
    const refusal = (overrides: Record<string, unknown> = {}) => ({
      id: "gen-1760934000-refuse",
      choices: [
        {
          finish_reason: "content_filter",
          message: { role: "assistant", content: null, refusal: refusalText },
        },
      ],
      usage: { prompt_tokens: 574, completion_tokens: 12, cost: 0.000252 },
      ...overrides,
    });

    it.each([
      ["refusal_and_content_filter", { finish_reason: "content_filter", message: { role: "assistant", content: null, refusal: "No." } }],
      ["refusal_field", { finish_reason: "stop", message: { role: "assistant", content: null, refusal: "No." } }],
      ["content_filter", { finish_reason: "content_filter", message: { role: "assistant", content: null } }],
    ] as const)("names the accepted refusal signal %s (closed vocabulary, no provider text)", async (signal, choice) => {
      respond({ id: "gen-s", choices: [choice], usage: { prompt_tokens: 1, completion_tokens: 1 } });
      expect(await client().complete(messages, tools, "required")).toMatchObject({ refused: true, refusalSignal: signal });
    });

    it("returns refused=true with usage and id, and never hands the refusal text to the caller", async () => {
      respond(refusal());
      const reply = await client().complete(messages, tools, "required");
      expect(reply).toMatchObject({
        refused: true,
        content: null,
        toolCalls: [],
        promptTokens: 574,
        completionTokens: 12,
        costUsd: 0.000252,
        providerId: "gen-1760934000-refuse",
      });
      expect(JSON.stringify(reply)).not.toMatch(/LEAKME|person@|sorry/);
    });

    it.each([
      ["refusal text with finish_reason stop", { finish_reason: "stop", message: { role: "assistant", content: null, refusal: "No." } }],
      ["content_filter without refusal text or content", { finish_reason: "content_filter", message: { role: "assistant", content: null } }],
      ["content_filter with partial content", { finish_reason: "content_filter", message: { role: "assistant", content: "I cannot" } }],
    ])("treats %s as an explicit refusal", async (_name, choice) => {
      respond({ id: "gen-x", choices: [choice], usage: { prompt_tokens: 5, completion_tokens: 1 } });
      expect(await client().complete(messages, tools, "required")).toMatchObject({ refused: true, content: null, toolCalls: [] });
    });

    it.each([
      ["a refusal that also returns tool calls", { finish_reason: "tool_calls", message: { role: "assistant", content: null, refusal: "No.", tool_calls: [toolCall] } }, "refusal_with_tool_calls"],
      ["finish_reason error", { finish_reason: "error", message: { role: "assistant", content: "partial" } }, "finish_reason_error"],
      ["a truncated answer (finish_reason length)", { finish_reason: "length", message: { role: "assistant", content: "cut o" } }, "truncated"],
      ["plain text where a tool call was required", { finish_reason: "stop", message: { role: "assistant", content: "I will not do that." } }, "required_tool_missing"],
      ["an empty assistant message", { finish_reason: "stop", message: { role: "assistant", content: "  " } }, "empty_message"],
      ["an unknown finish_reason with no content", { finish_reason: "mystery", message: { role: "assistant", content: null } }, "empty_message"],
    ])("still fails closed on %s, with a closed-vocabulary detail", async (_name, choice, detail) => {
      respond({ id: "gen-y", choices: [choice], usage: { prompt_tokens: 40, completion_tokens: 3, cost: 0.00002 } });
      const failure = await client().complete(messages, tools, "required").catch((e: unknown) => e);
      expect(failure).toBeInstanceOf(LlmTransportException);
      expect(failure).toMatchObject({ code: "invalid_response", detail });
    });

    it("keeps the billed usage and generation id of a rejected response, without any of its text", async () => {
      respond({
        id: "gen-billed-1",
        choices: [{ finish_reason: "error", message: { role: "assistant", content: "SECRET_BODY victim@example.test" } }],
        usage: { prompt_tokens: 100, completion_tokens: 7, cost: 0.00005 },
      });
      const failure = (await client().complete(messages, tools).catch((e: unknown) => e)) as LlmTransportException;
      expect(failure.providerId).toBe("gen-billed-1");
      expect(failure.usage).toEqual({ promptTokens: 100, completionTokens: 7, costUsd: 0.00005 });
      expect(JSON.stringify(failure)).not.toMatch(/SECRET_BODY|victim/);
    });

    it("does not trust malformed evidence from a rejected response", async () => {
      respond({ id: "bad id!", choices: "nope", usage: { prompt_tokens: -5, completion_tokens: "x", cost: "free" } });
      const failure = (await client().complete(messages, tools).catch((e: unknown) => e)) as LlmTransportException;
      expect(failure).toMatchObject({ code: "invalid_response", detail: "schema_mismatch" });
      expect(failure.providerId).toBeNull();
      expect(failure.usage).toBeNull();
    });

    it("an HTTP 403 content-policy envelope is a refusal; any other 403 stays an authorization failure", async () => {
      const envelope = (errorType?: string) =>
        JSON.stringify({ error: { code: 403, message: "Flagged: sk-or-v1-LEAKME", ...(errorType ? { metadata: { error_type: errorType } } : {}) } });
      for (const [body, expected] of [
        [envelope("refusal"), "content_policy"],
        [envelope("content_policy_violation"), "content_policy"],
        [envelope("permission_denied"), "unauthorized"],
        [envelope(), "unauthorized"],
        ["", "unauthorized"],
        ["x".repeat(9000), "unauthorized"],
      ] as const) {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body, { status: 403 })));
        const failure = await client().complete(messages, tools).catch((e: unknown) => e);
        expect(failure).toMatchObject({ code: expected });
        expect(JSON.stringify(failure)).not.toMatch(/LEAKME/);
      }
    });
  });

  const leakyMessage =
    "synthetic-unit-test-key victim@example.test +966555123456 PROMPT_ECHO";
  const envelope = (code: number, errorType?: string, message = leakyMessage) =>
    JSON.stringify({
      error: {
        code,
        message,
        ...(errorType ? { metadata: { error_type: errorType } } : {}),
      },
    });

  it.each([
    [401, envelope(401, "authentication"), "unauthorized"],
    [403, envelope(403, "permission_denied"), "unauthorized"],
    [402, envelope(402, "payment_required"), "insufficient_credit"],
    [402, leakyMessage, "insufficient_credit"],
    [429, envelope(429, "rate_limit_exceeded"), "rate_limited"],
    [429, leakyMessage, "rate_limited"],
    [408, leakyMessage, "timeout"],
    [400, envelope(400, "invalid_request"), "invalid_request"],
    [413, leakyMessage, "invalid_request"],
    [422, envelope(422, "unprocessable"), "invalid_request"],
    [500, leakyMessage, "provider_error"],
    [502, envelope(502, "provider_unavailable"), "provider_error"],
    [503, envelope(503, "provider_overloaded"), "provider_error"],
    [504, "", "provider_error"],
    // 404 is ambiguous by status alone: only an explicit data-policy / ZDR statement is reported as privacy routing.
    [
      404,
      envelope(404, undefined, "No endpoints found matching your data policy"),
      "privacy_routing_unavailable",
    ],
    [
      404,
      envelope(
        404,
        undefined,
        "No endpoints available: Zero-Data-Retention required",
      ),
      "privacy_routing_unavailable",
    ],
    [
      404,
      envelope(404, undefined, "No ZDR provider is available for this model"),
      "privacy_routing_unavailable",
    ],
    [
      404,
      envelope(404, undefined, "Model zdrx not found"),
      "endpoint_unavailable",
    ],
    [404, envelope(404, "not_found"), "endpoint_unavailable"],
    [404, leakyMessage, "endpoint_unavailable"],
    [418, leakyMessage, "unexpected_status"],
    [307, leakyMessage, "unexpected_status"],
  ])(
    "classifies HTTP %s deterministically (case %#) without echoing any body text",
    async (status, body, expected) => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(new Response(body, { status })),
      );
      const failure = await client()
        .complete(messages, tools)
        .catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(LlmTransportException);
      expect(failure).toMatchObject({ code: expected });
      expect(JSON.stringify(failure)).not.toMatch(
        /synthetic-unit-test-key|victim|966555123456|PROMPT_ECHO|data policy/i,
      );
      expect(fetch).toHaveBeenCalledTimes(1);
    },
  );

  it("keeps privacy routing strict in the request and never relaxes it after a policy failure", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(
            envelope(
              404,
              undefined,
              "No endpoints found matching your data policy",
            ),
            { status: 404 },
          ),
        ),
    );
    await client()
      .complete(messages, tools)
      .catch(() => undefined);
    expect(fetch).toHaveBeenCalledTimes(1); // no retry with weaker settings
    expect(
      JSON.parse(String(vi.mocked(fetch).mock.calls[0]?.[1]?.body)).provider,
    ).toEqual({
      data_collection: "deny",
      zdr: true,
      require_parameters: true,
    });
  });

  it("ignores oversized, malformed or hostile error bodies and still classifies by status", async () => {
    for (const body of [
      "x".repeat(50_000),
      '{"error":',
      '{"error":{"metadata":{"error_type":"A".repeat(500)}}}',
      "[]",
      "null",
    ]) {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(new Response(body, { status: 429 })),
      );
      expect(
        await client()
          .complete(messages, tools)
          .catch((e: unknown) => e),
      ).toMatchObject({ code: "rate_limited" });
    }
    // A body-supplied error_type can never override the HTTP status class.
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(envelope(500, "authentication"), { status: 500 }),
        ),
    );
    expect(
      await client()
        .complete(messages, tools)
        .catch((e: unknown) => e),
    ).toMatchObject({ code: "provider_error" });
    // Only a 404 may be refined by body text; the same phrase on other statuses is ignored.
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(envelope(400, undefined, "data policy"), {
            status: 400,
          }),
        ),
    );
    expect(
      await client()
        .complete(messages, tools)
        .catch((e: unknown) => e),
    ).toMatchObject({ code: "invalid_request" });
  });

  it("does not leak a network exception or retry", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new Error("secret victim@example.test")),
    );
    const failure = await client()
      .complete(messages, tools)
      .catch((error: unknown) => error);
    expect(failure).toMatchObject({ code: "network_error" });
    expect(JSON.stringify(failure)).not.toMatch(/secret|victim/);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each([
    {},
    { choices: [] },
    { choices: [...completion().choices, ...completion().choices] },
    completion({ role: "user", content: "bad role" }),
    completion({ role: "assistant", content: "  " }),
    completion({ role: "assistant", content: "x".repeat(12_001) }),
    completion({ role: "assistant", tool_calls: [toolCall, toolCall] }),
    completion({
      role: "assistant",
      tool_calls: [{ ...toolCall, id: "x".repeat(129) }],
    }),
    completion({
      role: "assistant",
      tool_calls: [
        { ...toolCall, function: { name: "x".repeat(65), arguments: "{}" } },
      ],
    }),
    completion({
      role: "assistant",
      tool_calls: [
        {
          ...toolCall,
          function: {
            name: "list_public_bootcamps",
            arguments: "x".repeat(2_001),
          },
        },
      ],
    }),
    completion({
      role: "assistant",
      tool_calls: [1, 2, 3, 4, 5].map((id) => ({
        ...toolCall,
        id: `call_${id}`,
      })),
    }),
    completion(undefined, { prompt_tokens: -1 }),
    completion(undefined, { completion_tokens: 1.5 }),
    completion(undefined, { total_tokens: Number.MAX_SAFE_INTEGER + 1 }),
    completion(undefined, { cost: -1 }),
    { choices: [{ ...completion().choices[0], finish_reason: "length" }] },
    { choices: [{ ...completion().choices[0], finish_reason: "tool_calls" }] },
    {
      choices: [
        {
          message: { role: "assistant", tool_calls: [toolCall] },
          finish_reason: "stop",
        },
      ],
    },
  ])(
    "rejects malformed, ambiguous or oversized model responses %#",
    async (body) => {
      respond(body);
      await expect(client().complete(messages, tools)).rejects.toMatchObject({
        code: "invalid_response",
      });
    },
  );

  it("rejects non-JSON without exposing its content", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("victim@example.test")),
    );
    const failure = await client()
      .complete(messages, tools)
      .catch((error: unknown) => error);
    expect(failure).toMatchObject({ code: "invalid_response" });
    expect(JSON.stringify(failure)).not.toContain("victim");
  });

  it.each([true, false])(
    "caps raw response bytes with/without advertised length (%s)",
    async (header) => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(
          new Response("x".repeat(65_537), {
            headers: header ? { "content-length": "65537" } : undefined,
          }),
        ),
      );
      await expect(client().complete(messages, tools)).rejects.toMatchObject({
        code: "invalid_response",
      });
    },
  );

  it("rejects tool calls when final text is required", async () => {
    respond(completion({ role: "assistant", tool_calls: [toolCall] }));
    await expect(
      client().complete(messages, tools, "none"),
    ).rejects.toMatchObject({ code: "invalid_response" });
  });

  it("rejects missing tool calls on a required grounding turn", async () => {
    respond(completion());
    await expect(
      client().complete(messages, tools, "required"),
    ).rejects.toMatchObject({ code: "invalid_response" });
  });

  it("rejects tool calls when no tools were declared", async () => {
    respond(completion({ role: "assistant", tool_calls: [toolCall] }));
    await expect(client().complete(messages, [])).rejects.toMatchObject({
      code: "invalid_response",
    });
  });

  it("times out even if the mocked fetch ignores abort", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(() => new Promise(() => undefined)),
    );
    const result = client({ AI_SUPPORT_REQUEST_TIMEOUT_MS: 1_000 }).complete(
      messages,
      tools,
    );
    const assertion = expect(result).rejects.toMatchObject({ code: "timeout" });
    await vi.advanceTimersByTimeAsync(1_000);
    await assertion;
    expect(vi.mocked(fetch).mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("bounds slow streaming bodies by the same request timeout", async () => {
    vi.useFakeTimers();
    const response = new Response(
      new ReadableStream({
        start() {
          /* deliberately stalled */
        },
      }),
    );
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));
    const assertion = expect(
      client({ AI_SUPPORT_REQUEST_TIMEOUT_MS: 1_000 }).complete(
        messages,
        tools,
      ),
    ).rejects.toMatchObject({ code: "timeout" });
    await vi.advanceTimersByTimeAsync(1_000);
    await assertion;
  });

  it("uses a conversation abort signal without forwarding its sensitive reason", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(() => new Promise(() => undefined)),
    );
    const controller = new AbortController();
    const assertion = expect(
      client().complete(messages, tools, "auto", controller.signal),
    ).rejects.toMatchObject({ code: "timeout" });
    controller.abort("private conversation");
    await assertion;
  });

  it("avoids network for an already expired conversation", async () => {
    vi.stubGlobal("fetch", vi.fn());
    await expect(
      client().complete(messages, tools, "auto", AbortSignal.abort()),
    ).rejects.toMatchObject({ code: "timeout" });
    expect(fetch).not.toHaveBeenCalled();
  });
});
