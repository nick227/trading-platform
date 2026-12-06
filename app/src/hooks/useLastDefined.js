import { useState } from 'react'

/** The value, or while it is undefined (a new query loading) the last one that was defined. */
export function useLastDefined(value) {
  const [last, setLast] = useState(value)
  if (value !== undefined && value !== last) setLast(value)
  return value === undefined ? last : value
}
