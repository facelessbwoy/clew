# NVIDIA NIM Provider (`skye-frontend/proxy/providers/Nvidia/`)

In-process Anthropic Messages ↔ OpenAI Chat Completions adapter for hosted NVIDIA NIM (`https://integrate.api.nvidia.com/v1`), defaulting to **`nvidia/nemotron-3.5-super-vl-120b-a12b`**.

## Running locally with your key

```bash
export NVIDIA_API_KEY="nvapi-..."
cd skye-frontend
node server.js
```

Open the web UI, go to **Settings**, select **Provider → NVIDIA NIM**, choose a **Reasoning effort** (`High`, `Low`, or `Off`), optionally click **Test connection**, then click **Apply & restart CLI**.

## Environment variables (server-side only)

| Variable | Default | Purpose |
| --- | --- | --- |
| `NVIDIA_API_KEY` | *(required)* | Hosted NVIDIA API catalog key (`Authorization: Bearer`). Never sent to the browser. |
| `NIM_DEFAULT_MODEL` | `nvidia/nemotron-3.5-super-vl-120b-a12b` | Overrides the default model slug. |
| `NIM_UPSTREAM_BASE_URL` | `https://integrate.api.nvidia.com/v1` | Overrides upstream base URL (useful for local mock testing or OpenAI-only self-hosted NIM). |

## Behavior & quirks handled

- **Model aliases:** Maps `haiku`, `sonnet`, `opus`, and `claude-*` internal calls to the active NIM model so background/subagent requests don't 404.
- **Completion cap:** Clamps `max_tokens` to `131072` (default `16384` so reasoning doesn't starve final answers).
- **Reasoning tokens:** Translates `reasoning_content` deltas into Anthropic `thinking` blocks (with synthetic `signature_delta` on close), or disables reasoning with `reasoning_effort: "none"` and `chat_template_kwargs: { enable_thinking: false }`.
- **Vision:** Passes base64 Anthropic `image` blocks through as OpenAI `image_url` data URLs.
- **Tool calling:** Splits `tool_result` blocks into separate `role: "tool"` messages, handles parallel fragmented `tool_calls` in SSE, and downgrades forced `tool_choice` on zero-argument tools (`properties: {}`) to `"auto"` to avoid invented keys on vLLM.
- **Loopback security:** `/proxy/nim/*` only accepts direct loopback sockets (`127.0.0.1`/`::1`) without `X-Forwarded-*` headers and authenticated with the server's ephemeral per-boot `PROXY_TOKEN`.
