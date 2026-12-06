import { useEffect, useState } from 'react'
import { get } from '../../api/client'
import { customizeImportedSchedule, importResearchSchedule } from './communityApi'

function educational(schedules) {
  return (schedules || []).filter(pkg => pkg.slots && pkg.slots.length && pkg.slots.every(slot => slot.category === 'research'))
}

export default function ScheduleImport({ schedules }) {
  const packages = educational(schedules)
  const [partners, setPartners] = useState([])
  const [partnerId, setPartnerId] = useState('')
  const [approved, setApproved] = useState(false)
  const [imported, setImported] = useState(null)
  const [disabled, setDisabled] = useState([])
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const pkg = packages[0]

  useEffect(() => {
    let live = true
    get('/research-partners')
      .then(rows => { if (live) setPartners(Array.isArray(rows) ? rows : []) })
      .catch(err => { if (live) setError(err.serverMessage || err.message || 'Your Research Partners could not be loaded.') })
    return () => { live = false }
  }, [])

  if (!pkg) return null

  const onImport = async event => {
    event.preventDefault()
    setBusy(true)
    setError('')
    const agentBindings = {}
    for (const slot of pkg.slots) agentBindings[slot.slotKey] = { partnerId }
    try {
      const saved = await importResearchSchedule(pkg.id, { approved: true, agentBindings })
      setImported(saved)
      setNotice('Imported onto your Research Partner. The published schedule is unchanged and no order is placed.')
    } catch (err) {
      setError(err.serverMessage || err.message || 'The schedule could not be imported.')
    } finally {
      setBusy(false)
    }
  }

  const onCustomize = async event => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const saved = await customizeImportedSchedule(pkg.id, {
        expectedRevision: imported.revision,
        disabledSlotKeys: disabled
      })
      setImported(saved)
      setNotice('Your copy was updated. The published schedule is unchanged and no order is placed.')
    } catch (err) {
      setError(err.serverMessage || err.message || 'Your copy could not be updated.')
    } finally {
      setBusy(false)
    }
  }

  return <section data-testid="schedule-import">
    {!imported && <form onSubmit={onImport}>
      <label htmlFor="import-agent">Use your Research Partner</label>
      <select id="import-agent" required value={partnerId} onChange={event => setPartnerId(event.target.value)}>
        <option value="">Choose a Research Partner</option>
        {partners.map(agent => <option key={agent.id} value={agent.id}>{agent.name}</option>)}
      </select>
      <label>
        <input type="checkbox" checked={approved} onChange={event => setApproved(event.target.checked)} />
        I approve this educational research schedule
      </label>
      <button className="tl-btn tl-btn--primary tl-btn--sm" type="submit" disabled={busy || !approved || !partnerId}>Import research schedule</button>
    </form>}
    {imported && <form onSubmit={onCustomize}>
      <fieldset>
        <legend>Skip an activity on your copy</legend>
        {pkg.slots.map(slot => <label key={slot.slotKey}>
          <input type="checkbox" checked={disabled.includes(slot.slotKey)} onChange={event => {
            setDisabled(current => event.target.checked ? [...current, slot.slotKey] : current.filter(key => key !== slot.slotKey))
          }} />
          {slot.title}
        </label>)}
      </fieldset>
      <button className="tl-btn tl-btn--secondary tl-btn--sm" type="submit" disabled={busy || disabled.length === pkg.slots.length}>Save your copy</button>
    </form>}
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert">{error}</p>}
  </section>
}
