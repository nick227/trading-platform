import { useCallback, useEffect, useState } from 'react'
import ActivityCalendar from './ActivityCalendar'
import * as communityApi from './communityApi'

export default function ProfileCalendar({ handle }) {
  const [state, setState] = useState({ status: 'loading', data: null })
  const load = useCallback(async month => {
    setState(current => ({ ...current, status: 'loading' }))
    try {
      setState({ status: 'ready', data: await communityApi.loadProfileCalendar(handle, month) })
    } catch {
      setState({ status: 'error', data: null })
    }
  }, [handle])
  useEffect(() => { load(null) }, [load])
  if (state.status === 'error' || !state.data) return null
  return (
    <ActivityCalendar
      days={state.data.days}
      month={state.data.month}
      today={state.data.today}
      loading={state.status === 'loading'}
      onMonth={load}
      mode="readonly"
    />
  )
}
