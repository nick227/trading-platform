import { useState } from 'react'
import { startProfileConversation } from './communityApi'

export default function ProfileConversation({ handle }) {
  const [question, setQuestion] = useState('')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const onSubmit = async event => {
    event.preventDefault()
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await startProfileConversation(handle, question)
      setQuestion('')
      setNotice('Your question is saved on your private conversation. It does not change this profile or place an order.')
    } catch (err) {
      setError(err?.serverMessage || err?.message || 'The question could not be saved.')
    } finally {
      setBusy(false)
    }
  }
  return <form className="rp-form" data-testid="converse-form" onSubmit={onSubmit}>
    <label htmlFor="profile-question">Ask privately</label>
    <textarea id="profile-question" required maxLength={2000} rows={3} value={question}
      onChange={event => setQuestion(event.target.value)} />
    <button className="tl-btn tl-btn--primary tl-btn--sm" type="submit" disabled={busy}>Save private question</button>
    {notice && <p role="status" className="tl-section-note">{notice}</p>}
    {error && <p role="alert" className="tl-neg tl-small">{error}</p>}
  </form>
}
