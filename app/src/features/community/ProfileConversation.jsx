import { useEffect, useState } from 'react'
import { listProfileConversation, startProfileConversation } from './communityApi'

export default function ProfileConversation({ handle }) {
  const [question, setQuestion] = useState('')
  const [history, setHistory] = useState([])
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const load = async () => {
    const rows = await listProfileConversation(handle)
    setHistory(rows)
    return rows
  }

  useEffect(() => {
    let live = true
    listProfileConversation(handle)
      .then(rows => { if (live) setHistory(current => current.length ? current : rows) })
      .catch(err => { if (live) setError(err.serverMessage || err.message || 'The conversation could not be loaded.') })
    return () => { live = false }
  }, [handle])

  const onSubmit = async event => {
    event.preventDefault()
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const saved = await startProfileConversation(handle, question)
      setQuestion('')
      setHistory(current => [saved, ...current.filter(item => item.id !== saved.id)])
      setNotice(saved.researchEnabled === false
        ? 'Your question is saved. Research AI is not enabled, so there is no answer yet. No order is placed.'
        : 'This answer uses published material and your private conversation. It does not change the profile or place an order.')
      const rows = await load()
      if (Array.isArray(rows) && rows.some(item => item.id === saved.id)) setHistory(rows)
    } catch (err) {
      setError(err.serverMessage || err.message || 'The question could not be researched.')
    } finally {
      setBusy(false)
    }
  }

  return <section data-testid="converse-panel">
    {history.length > 0 && <ol data-testid="converse-history">
      {history.map(item => <li key={item.id}>
        <p>{item.question}</p>
        {item.answer
          ? <p data-testid="converse-answer">{item.answer}</p>
          : <p>Waiting for research.</p>}
      </li>)}
    </ol>}
    <form className="rp-form" data-testid="converse-form" onSubmit={onSubmit}>
      <label htmlFor="profile-question">Ask privately</label>
      <textarea id="profile-question" required maxLength={2000} rows={3} value={question}
        onChange={event => setQuestion(event.target.value)} />
      <button className="tl-btn tl-btn--primary tl-btn--sm" type="submit" disabled={busy}>Ask</button>
      {notice && <p role="status" className="tl-section-note">{notice}</p>}
      {error && <p role="alert" className="tl-neg tl-small">{error}</p>}
    </form>
  </section>
}
