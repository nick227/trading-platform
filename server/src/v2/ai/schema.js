// The desk partner's reply, as strict JSON (OpenAI structured outputs: every field required, nulls explicit).
const str = { type: 'string' }
const nstr = { type: ['string', 'null'] }
const nnum = { type: ['number', 'null'] }
const claim = {
  type: 'object', additionalProperties: false, required: ['text', 'source'],
  properties: { text: str, source: { type: 'string', enum: ['measured', 'user', 'opinion'] } },
}
export const READ_TOOLS = ['idea', 'ae_context', 'news', 'earnings', 'size_check']
export const INPUT_KINDS = ['new_fact', 'preference', 'pressure', 'question', 'request', 'desk_view']
export const STANCES = ['take', 'wait', 'skip']

export const REPLY_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['input_kind', 'new_fact', 'request_reads', 'claims', 'stance_updates', 'proposal', 'impact'],
  properties: {
    input_kind: { type: 'string', enum: INPUT_KINDS },
    new_fact: nstr,
    request_reads: {
      type: 'array', items: {
        type: 'object', additionalProperties: false, required: ['tool', 'idea_id', 'symbol', 'entry', 'stop', 'goal'],
        properties: { tool: { type: 'string', enum: READ_TOOLS }, idea_id: nstr, symbol: nstr, entry: nnum, stop: nnum, goal: nnum },
      },
    },
    claims: { type: 'array', items: claim },
    stance_updates: {
      type: 'array', items: {
        type: 'object', additionalProperties: false, required: ['idea_id', 'stance', 'reasons', 'condition'],
        properties: { idea_id: str, stance: { type: 'string', enum: STANCES }, reasons: { type: 'array', items: claim }, condition: nstr },
      },
    },
    proposal: {
      anyOf: [{ type: 'null' }, {
        type: 'object', additionalProperties: false, required: ['idea_id', 'entry', 'stop', 'goal', 'window_end_ct', 'reason'],
        properties: { idea_id: str, entry: nnum, stop: nnum, goal: nnum, window_end_ct: nstr, reason: claim },
      }],
    },
    impact: {
      anyOf: [{ type: 'null' }, {
        type: 'object', additionalProperties: false,
        required: ['symbol', 'headline', 'level', 'relevance_today', 'conflicts_with_plan', 'action', 'source'],
        properties: {
          symbol: str, headline: str, level: { type: 'string', enum: ['noise', 'watch', 'high_risk'] },
          relevance_today: str, conflicts_with_plan: nstr,
          action: { type: 'string', enum: ['hold_steady', 'wait', 'skip_today', 'propose_change'] },
          source: { type: 'string', enum: ['user', 'news_read'] },
        },
      }],
    },
  },
}
