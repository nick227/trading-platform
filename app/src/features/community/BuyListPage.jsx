import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { loadBuyList } from './communityApi'
import BuyListEditor from './BuyListEditor'

export default function BuyListPage() {
  const { id } = useParams()
  const [state, setState] = useState(id ? { status: 'loading', list: null } : { status: 'ready', list: null })

  useEffect(() => {
    if (!id || id === 'new') return undefined
    let active = true
    loadBuyList(id)
      .then(list => { if (active) setState({ status: 'ready', list }) })
      .catch(err => { if (active) setState({ status: 'error', error: err.serverMessage || err.message }) })
    return () => { active = false }
  }, [id])

  if (state.status === 'loading') return <main className="tl-page"><p role="status">Loading Buy List…</p></main>
  if (state.status === 'error') return <main className="tl-page"><p role="alert">{state.error}</p></main>
  return <BuyListEditor initial={state.list} />
}
