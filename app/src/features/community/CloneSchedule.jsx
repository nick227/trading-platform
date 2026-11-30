import { useState } from 'react'
import { cloneProfileSchedule, customizeImportedSchedule } from './communityApi'

export default function CloneSchedule({ handle, slots }) {
  const [saved, setSaved] = useState(null)
  const [disabled, setDisabled] = useState([])
  const [approved, setApproved] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const onClone = async event => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const result = await cloneProfileSchedule(handle, { approved: true })
      setSaved(result)
      setNotice('Cloned onto your paper account. The original schedule is unchanged.')
    } catch (err) {
      setError(err.serverMessage || err.message || 'The schedule could not be cloned.')
    } finally {
      setBusy(false)
    }
  }

  const onCustomize = async event => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const result = await customizeImportedSchedule(saved.packageId, {
        expectedRevision: saved.revision,
        disabledSlotKeys: disabled
      })
      setSaved(result)
      setNotice('Your copy was updated. The original schedule is unchanged.')
    } catch (err) {
      setError(err.serverMessage || err.message || 'Your copy could not be updated.')
    } finally {
      setBusy(false)
    }
  }

  if (!saved) {
    return (
      <form data-testid="clone-schedule" onSubmit={onClone}>
        <button className="tl-btn tl-btn--sm" type="submit" data-testid="action-clone" disabled={busy || !approved}>
          {busy ? 'Cloning…' : 'Clone schedule'}
        </button>
        <label className="tl-small">
          <input type="checkbox" checked={approved} onChange={event => setApproved(event.target.checked)} />
          {' '}Clone onto my paper account
        </label>
        {error && <p role="alert" className="tl-neg tl-small">{error}</p>}
      </form>
    )
  }

  return (
    <form data-testid="clone-customize" onSubmit={onCustomize}>
      <fieldset>
        <legend className="tl-small">Skip an activity on your copy</legend>
        {(saved.slots || slots).map(slot => (
          <label key={slot.slotKey} className="tl-small">
            <input type="checkbox" checked={disabled.includes(slot.slotKey)} onChange={event => {
              setDisabled(current => event.target.checked ? [...current, slot.slotKey] : current.filter(key => key !== slot.slotKey))
            }} />
            {' '}{slot.title}
          </label>
        ))}
      </fieldset>
      <button className="tl-btn tl-btn--secondary tl-btn--sm" type="submit" disabled={busy || disabled.length === (saved.slots || slots).length}>
        Save your copy
      </button>
      {notice && <p role="status" className="tl-small">{notice}</p>}
      {error && <p role="alert" className="tl-neg tl-small">{error}</p>}
    </form>
  )
}
