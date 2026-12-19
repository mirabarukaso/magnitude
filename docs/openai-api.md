# OpenAI-compatible API (portable)

Magnitude exposes an OpenAI-style HTTP surface through the local service (`magnitude serve` / `run-portable.cmd`). Clients should use the **ACN** base URL (browser / Settings → API), not the engine’s internal bind address.

## Base URL

```text
http://127.0.0.1:<port>/inference/v1
```

- `<port>` comes from Settings / `MAGNITUDE_PORT` / automatic allocation.
- On the LAN (Network access on), use `http://<host>:<port>/inference/v1` and send the network API key when required.

### Auth

| Context | Auth |
|---------|------|
| Loopback (default) | Usually none |
| Network access + require API key | `Authorization: Bearer <key>` or `x-api-key: <key>` |

### Related non-OpenAI routes

| Method | Path | Notes |
|--------|------|--------|
| `GET` | `/health` | Service health (ACN) |
| `GET` | `/inference` | Plain-text banner listing inference paths |
| `GET` | `/props` | llama.cpp-style props (also `/inference/props`) |
| `GET` | `/` | Embedded browser UI (not the API banner) |

Optional (Settings): Anthropic-compatible `/inference/anthropic` — local ICN only on this branch; not covered here.

For maintainers: see the [route and telemetry boundaries](./portable-modules/runtime.md#api-and-telemetry--override) before merging upstream gateway changes.

Portable does **not** register cloud Codex / Hermes / Claude Code proxies. Use `/inference/v1` (and optional local Anthropic) against models on this machine.

---

## Supported OpenAI-style routes

| Method | Path (under base `/inference/v1`) | Status |
|--------|-------------------------------------|--------|
| `GET` | `/models` | Supported |
| `POST` | `/chat/completions` | Supported (JSON + SSE stream) |
| `POST` / `GET` | `/responses` | Supported (OpenAI Responses; same local generation path) |
| `GET` | `/models/{id}` | **Not** implemented |
| `POST` | `/completions` | **Not** implemented |
| `POST` | `/embeddings` | **Not** implemented |

Engine-native aliases (proxied by ACN):

| Method | Path | Same as |
|--------|------|---------|
| `GET` | `/props` or `/inference/props` | llama.cpp `n_ctx` probe |

---

## `GET /inference/v1/models`

Lists **Ready** local models that are offered for inference.

- **Fits** (after Measure): listed with served `context_length`.
- **Unassessed** Ready models: provisional listing (inventory / Fixed context).
- **DoesNotFit** / **Unsupported** (assessed): **omitted** from the list.
- Projector set to None → vision not advertised even if a file exists.

### Example response

```json
{
  "object": "list",
  "data": [
    {
      "id": "local:qwen3.8-27b-abliterated-q6_k:0a7c8fb668a6",
      "object": "model",
      "created": 0,
      "owned_by": "folder",
      "name": "Qwen3.8 27B Abliterated",
      "description": "Found in E:\\Models\\Magnitude",
      "context_length": 32768,
      "architecture": {
        "input_modalities": ["text"],
        "output_modalities": ["text"]
      },
      "supported_parameters": [
        "max_tokens",
        "temperature",
        "top_p",
        "top_k",
        "min_p",
        "presence_penalty",
        "frequency_penalty",
        "stop",
        "seed"
      ],
      "top_provider": {
        "context_length": 32768,
        "max_completion_tokens": 8192
      }
    }
  ]
}
```

Notes:

- `top_provider.max_completion_tokens` is about **¼ of served context** (capped).
- If the model supports tools / structured output / reasoning / vision, `supported_parameters` and `architecture.input_modalities` grow accordingly; reasoning models may include a `reasoning` object (`default_effort`, `supported_efforts`, …).
- Prefer `data[].context_length` (or `top_provider.context_length`) for client context sizing.

### Example request

```bash
curl http://127.0.0.1:10100/inference/v1/models
```

```powershell
Invoke-RestMethod http://127.0.0.1:10100/inference/v1/models
```

---

## `GET /props` (and `/inference/props`)

llama.cpp-compatible probe for clients that ignore `/models` context fields.

### Example response

```json
{
  "n_ctx": 32768,
  "total_slots": 1,
  "model_path": "E:\\Models\\Magnitude\\model.gguf",
  "model": "local:qwen3.8-27b-abliterated-q6_k:0a7c8fb668a6",
  "default_generation_settings": {
    "n_ctx": 32768
  }
}
```

- Prefers the **currently loaded** model when one is Ready; otherwise the first listed candidate.
- Empty catalog → `n_ctx: 4096`, empty `model_path`, `model` omitted.

---

## `POST /inference/v1/chat/completions`

Chat Completions against a **loadable** local model (`model` = id from `/models`). The service loads the model on demand if needed (first load may wait on hardware measurement + kernel compile).

### Request body (common fields)

| Field | Notes |
|-------|--------|
| `model` | Required model id from `/models` |
| `messages` | `system` / `developer` / `user` / `assistant` / `tool` |
| `stream` | `true` → SSE (`text/event-stream`) |
| `max_tokens` / `max_completion_tokens` | Output cap |
| `temperature`, `top_p`, `top_k`, `min_p` | Sampling |
| `presence_penalty`, `frequency_penalty`, `repetition_penalty` | Penalties |
| `stop`, `seed`, `logit_bias` | Stop sequences / seed / ban tokens (`-100` only) |
| `tools`, `tool_choice`, `parallel_tool_calls` | When the model advertises tools |
| `response_format` | When structured output is supported |
| `reasoning` / `reasoning_effort` / `enable_thinking` / `thinking_budget_tokens` / `chat_template_kwargs` | Reasoning models |
| `stream_options` | e.g. include usage on stream |
| `cache_prompt` | Default `true` |
| `cache_salt` | Optional prefix-cache salt (≤ 1024 chars) |
| `ignore_eos` | Default `false` |
| `timings_per_token` | Default `false`; when true, stream chunks may carry `timings` |
| `n` | Always treated as `1` |

User `content` may be a string or multimodal parts (`text` / `image_url`) when vision is advertised.

### Example request (non-streaming)

```bash
curl http://127.0.0.1:10100/inference/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d '{
    "model": "local:qwen3.8-27b-abliterated-q6_k:0a7c8fb668a6",
    "messages": [
      { "role": "user", "content": "Hello" }
    ],
    "temperature": 0.7,
    "max_tokens": 256
  }'
```

```powershell
Invoke-RestMethod http://127.0.0.1:10100/inference/v1/chat/completions `
  -Method Post -ContentType "application/json" `
  -Body '{"model":"local:qwen3.8-27b-abliterated-q6_k:0a7c8fb668a6","messages":[{"role":"user","content":"Hello"}]}'
```

### Example response (non-streaming)

```json
{
  "id": "chatcmpl-…",
  "object": "chat.completion",
  "created": 1734422400,
  "model": "local:qwen3.8-27b-abliterated-q6_k:0a7c8fb668a6",
  "choices": [
    {
      "index": 0,
      "message": {
        "role": "assistant",
        "content": "Hello! How can I help you today?"
      },
      "finish_reason": "stop"
    }
  ],
  "usage": {
    "prompt_tokens": 12,
    "completion_tokens": 9,
    "total_tokens": 21,
    "prompt_tokens_details": {
      "cached_tokens": 0
    }
  },
  "timings": {
    "cache_n": 0,
    "prompt_n": 12,
    "prompt_ms": 42.5,
    "time_to_first_token_ms": 48.1,
    "prompt_per_token_ms": 3.54,
    "prompt_per_second": 282.4,
    "predicted_n": 9,
    "predicted_ms": 120.0,
    "predicted_per_token_ms": 15.0,
    "predicted_per_second": 66.7,
    "sampler_ms": 1.2,
    "parser_ms": 0.4
  }
}
```

Optional response fields:

- `message.reasoning_content` — thinking / reasoning models
- `message.tool_calls` — `[{ "id", "type": "function", "function": { "name", "arguments" } }]`
- `timings.draft_n` / `timings.draft_n_accepted` — speculative decoding when used

### Example request (streaming)

```bash
curl http://127.0.0.1:10100/inference/v1/chat/completions \
  -H "Content-Type: application/json" \
  -N \
  -d '{
    "model": "local:qwen3.8-27b-abliterated-q6_k:0a7c8fb668a6",
    "stream": true,
    "messages": [{ "role": "user", "content": "Say hi in one sentence." }]
  }'
```

### Example stream (SSE)

Each event is `data: <json>\n\n`. Stream ends with `data: [DONE]\n\n`.

```text
data: {"id":"chatcmpl-…","object":"chat.completion.chunk","created":1734422400,"model":"local:…","choices":[{"index":0,"delta":{"role":"assistant","content":"Hi"},"finish_reason":null}]}

data: {"id":"chatcmpl-…","object":"chat.completion.chunk","created":1734422400,"model":"local:…","choices":[{"index":0,"delta":{"content":" there."},"finish_reason":null}]}

data: {"id":"chatcmpl-…","object":"chat.completion.chunk","created":1734422400,"model":"local:…","choices":[{"index":0,"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":14,"completion_tokens":3,"total_tokens":17,"prompt_tokens_details":{"cached_tokens":0}},"timings":{…}}

data: [DONE]
```

`delta` may also carry `reasoning_content` or partial `tool_calls`. Final chunk may include `usage` / `timings` depending on options.

---

## Client tips

1. **Base URL** must end at `/inference/v1` (do not append another `/v1`).
2. Use **`GET /models`** ids as `model` in chat completions (or `/responses`).
3. If a client only reads context from `/props`, call **`GET /props`** (or `/inference/props`).
4. First Load after a cold start can take longer (hardware measurement + kernel compile); subsequent requests reuse the loaded model.
5. Assessed **DoesNotFit** / **Unsupported** models are **omitted** from `/models`. The UI's **Force load** option for DoesNotFit does not change that listing rule. Unassessed Ready models appear provisionally; after Measure, only Fits stays listed with served `context_length`.
6. Observed decode speed and Drafter / MTP choices are UI / load-config concerns — they are not separate `/models` fields. Speculative decoding may show up in chat `timings.draft_n` / `draft_n_accepted` when used.

---

## See also

- Portable overview: [portable.md](./portable.md)
- Settings → **API** in the embedded UI (copy base URL + example curl / PowerShell)
