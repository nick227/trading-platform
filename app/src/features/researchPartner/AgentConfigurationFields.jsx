const LABELS = {
  tone: 'Tone',
  humor: 'Humor',
  verbosity: 'Verbosity',
  assertiveness: 'Assertiveness',
  technicality: 'Technicality',
  challenge: 'Challenge',
  skepticism: 'Skepticism',
  curiosity: 'Curiosity',
  contrarian: 'Contrarian thinking',
  patience: 'Patience',
  evidencePreference: 'Evidence preference',
  adaptability: 'Adaptability',
  decisiveness: 'Decisiveness'
}

function title(id) {
  return id.replaceAll('_', ' ')
}

function optionsFor(schema, field) {
  if (field === 'tone') return schema.tone
  if (field === 'evidencePreference') return schema.evidencePreference
  return schema.level
}

function grantedTools(schema, sources) {
  const tools = new Set()
  for (const source of schema.sources) {
    if (sources.includes(source.id)) source.tools.forEach(tool => tools.add(tool))
  }
  return tools
}

export default function AgentConfigurationFields({ schema, value, onChange, disabled }) {
  if (!schema || !value?.personality) return null
  const setGroup = (group, field, next) => onChange({
    ...value,
    personality: {
      ...value.personality,
      [group]: { ...value.personality[group], [field]: next }
    }
  })
  const toggleSource = sourceId => {
    const selected = value.sources.includes(sourceId)
    const sources = selected
      ? value.sources.filter(id => id !== sourceId)
      : [...value.sources, sourceId]
    if (sources.length === 0) return
    const allowed = grantedTools(schema, sources)
    const tools = [...new Set([
      ...value.tools.filter(tool => allowed.has(tool)),
      ...(selected ? [] : schema.sources.find(source => source.id === sourceId).tools)
    ])]
    if (tools.length === 0) return
    onChange({ ...value, sources, tools })
  }
  const toggleTool = toolId => {
    const tools = value.tools.includes(toolId)
      ? value.tools.filter(id => id !== toolId)
      : [...value.tools, toolId]
    if (tools.length === 0) return
    onChange({ ...value, tools })
  }
  const allowed = grantedTools(schema, value.sources)
  return <div className="rp-form">
    <label htmlFor="rp-preset-start">Start from a preset</label>
    <select id="rp-preset-start" value="" disabled={disabled}
      onChange={event => { if (event.target.value) onChange(schema.presets[event.target.value]) }}>
      <option value="">Keep these values</option>
      <option value="balanced">Balanced</option>
      <option value="skeptical">Skeptical</option>
      <option value="exploratory">Exploratory</option>
    </select>
    {schema.conversational.map(field => <span key={field}>
      <label htmlFor={'rp-voice-' + field}>{LABELS[field]}</label>
      <select id={'rp-voice-' + field} disabled={disabled} value={value.personality.conversational[field]}
        onChange={event => setGroup('conversational', field, event.target.value)}>
        {optionsFor(schema, field).map(option => <option key={option} value={option}>{option}</option>)}
      </select>
    </span>)}
    {schema.analytical.map(field => <span key={field}>
      <label htmlFor={'rp-analysis-' + field}>{LABELS[field]}</label>
      <select id={'rp-analysis-' + field} disabled={disabled} value={value.personality.analytical[field]}
        onChange={event => setGroup('analytical', field, event.target.value)}>
        {optionsFor(schema, field).map(option => <option key={option} value={option}>{option}</option>)}
      </select>
    </span>)}
    <label htmlFor="rp-outlook">Analytical outlook</label>
    <select id="rp-outlook" disabled={disabled} value={value.methodology}
      onChange={event => onChange({ ...value, methodology: event.target.value })}>
      {schema.methodology.map(option => <option key={option} value={option}>{title(option)}</option>)}
    </select>
    <fieldset>
      <legend>Information sources</legend>
      {schema.sources.map(source => <label key={source.id}>
        <input type="checkbox" disabled={disabled} checked={value.sources.includes(source.id)}
          onChange={() => toggleSource(source.id)} /> {title(source.id)}
      </label>)}
    </fieldset>
    <fieldset>
      <legend>Research capabilities</legend>
      {schema.sources.flatMap(source => source.tools).filter((tool, index, list) => list.indexOf(tool) === index)
        .filter(tool => allowed.has(tool)).map(tool => <label key={tool}>
          <input type="checkbox" disabled={disabled} checked={value.tools.includes(tool)}
            onChange={() => toggleTool(tool)} /> {title(tool)}
        </label>)}
    </fieldset>
  </div>
}
