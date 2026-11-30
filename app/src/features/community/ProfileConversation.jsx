import { useEffect, useState } from 'react'
import { listProfileConversation, startProfileConversation } from './communityApi'

export default function ProfileConversation({ handle }) {
  const [question, setQuestion] = useState('')
  const [history, setHistory] = useState([])
  const [status, setStatus] = useState('loading')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    setStatus('loading')
    listProfileConversation(handle)
      .then(rows => {
        if (!live) return
        setHistory(Array.isArray(rows) ? rows : [])
        setStatus('ready')
      })
      .catch(err => {
        if (!live) return
        setError(err.serverMessage || err.message || 'The conversation could not be loaded.')
        setStatus('error')
      })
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
      setNotice(saved.researchEnabled === false ? 'Saved. An answer appears when research is available.' : 'Answer ready.')
      const rows = await listProfileConversation(handle)
      if (Array.isArray(rows)) setHistory(rows)
    } catch (err) {
      setError(err.serverMessage || err.message || 'The question could not be researched.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="tl-converse" data-testid="converse-panel" aria-label="Private conversation">
      {status === 'loading' && <p role="status">Loading conversation…</p>}
      {status === 'ready' && history.length > 0 && (
        <ol className="tl-converse-history" data-testid="converse-history">
          {history.map(item => (
            <li key={item.id}>
              <p className="tl-converse-question">{item.question}</p>
              {item.answer
                ? <p className="tl-converse-answer" data-testid="converse-answer">{item.answer}</p>
                : <p className="tl-small tl-muted">Waiting for an answer.</p>}
            </li>
          ))}
        </ol>
      )}
      <form className="tl-studio-form" data-testid="converse-form" onSubmit={onSubmit}>
        <label className="tl-studio-field" htmlFor="profile-question">
          Ask
          <textarea id="profile-question" aria-label="Ask privately" required maxLength={2000} rows={3} value={question}
            onChange={event => setQuestion(event.target.value)} />
        </label>
        <button className="tl-btn tl-btn--sm" type="submit" disabled={busy || status === 'loading'}>
          {busy ? 'Researching…' : 'Ask'}
        </button>
        {notice && <p role="status" className="tl-small tl-muted">{notice}</p>}
        {error && <p role="alert" className="tl-neg tl-small">{error}</p>}
      </form>
    </section>
  )
}
