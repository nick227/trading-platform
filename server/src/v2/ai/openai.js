// Minimal OpenAI Chat Completions client for the desk partner: one call, strict JSON-schema output.
// The model comes from config (V2_AI_MODEL). The default is the one that passed the eval (server/eval/desk,
// 2026-12-21: gpt-5.4-mini passed twice; the gpt-4o-mini baseline missed new facts).
const URL = 'https://api.openai.com/v1/chat/completions'
export const DEFAULT_MODEL = 'gpt-5.4-mini'
// USD per million tokens [input, output], from OpenAI's model pages (2026-12-21). Unknown models need env prices.
export const PRICES = Object.freeze({ 'gpt-5.4-mini': [0.75, 4.5], 'gpt-4o-mini': [0.15, 0.6], 'gpt-4.1-mini': [0.4, 1.6] })

const reasoningModel = (m) => /^(gpt-5|o\d)/.test(m)

export async function chatJson({ model = process.env.V2_AI_MODEL || DEFAULT_MODEL, messages, schema, name = 'desk_reply',
  apiKey = process.env.OPENAI_API_KEY, fetchImpl = fetch, timeoutMs = 45_000, maxTokens = 1400 }) {
  if (!apiKey) throw Object.assign(new Error('OpenAI is not configured'), { code: 'NO_KEY' })
  const body = {
    model, messages,
    response_format: { type: 'json_schema', json_schema: { name, strict: true, schema } },
    ...(reasoningModel(model)
      ? { max_completion_tokens: maxTokens + 2000, reasoning_effort: 'low' }
      : { temperature: 0.2, max_tokens: maxTokens }),
  }
  let res
  try {
    res = await fetchImpl(URL, { method: 'POST', headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) })
  } catch (err) {
    throw Object.assign(new Error('OpenAI could not be reached'), { code: 'UPSTREAM', cause: err })
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(`OpenAI ${res.status}: ${data?.error?.message?.slice(0, 200) ?? ''}`), { code: 'UPSTREAM', status: res.status })
  const choice = data.choices?.[0]
  if (choice?.message?.refusal) throw Object.assign(new Error('The model declined to answer'), { code: 'REFUSED' })
  let json
  try { json = JSON.parse(choice?.message?.content ?? '') } catch { throw Object.assign(new Error('The model returned malformed JSON'), { code: 'BAD_JSON' }) }
  return { json, usage: data.usage ?? null, model: data.model ?? model, finish: choice?.finish_reason ?? null }
}
