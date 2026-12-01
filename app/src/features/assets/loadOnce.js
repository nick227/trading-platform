const flights = new Map()

export function loadOnce(key, factory) {
  const current = flights.get(key)
  if (current) return current
  const flight = factory().finally(() => {
    if (flights.get(key) === flight) flights.delete(key)
  })
  flights.set(key, flight)
  return flight
}

export function settle(promise) {
  return promise.then(value => ({ ok: true, value })).catch(error => ({ ok: false, error }))
}
