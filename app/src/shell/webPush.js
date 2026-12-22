// Browser side of Web Push: register /sw.js, subscribe with the server's VAPID key, hand the subscription over.

export function pushSupport(nav = typeof navigator !== 'undefined' ? navigator : null, win = typeof window !== 'undefined' ? window : null) {
  const ua = nav?.userAgent ?? ''
  const iOS = /iPad|iPhone|iPod/.test(ua) || (ua.includes('Macintosh') && (nav?.maxTouchPoints ?? 0) > 1)
  const standalone = Boolean(win?.matchMedia?.('(display-mode: standalone)')?.matches || nav?.standalone)
  const supported = Boolean(nav?.serviceWorker && win && 'PushManager' in win && 'Notification' in win)
  // iPhone Safari only allows push from a Home Screen app (iOS 16.4+).
  return { supported: supported && (!iOS || standalone), iosNeedsHomeScreen: iOS && !standalone, permission: win?.Notification?.permission ?? 'default' }
}

function urlBase64ToUint8Array(base64) {
  const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')
  const raw = window.atob(padded)
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

export function deviceLabel(ua = typeof navigator !== 'undefined' ? navigator.userAgent : '') {
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser'
  const os = /iPhone|iPad/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : ''
  return [browser, os].filter(Boolean).join(' on ')
}

/** Asks permission, subscribes this browser and returns the JSON the server expects. */
export async function subscribeThisDevice(vapidPublicKey) {
  if (!vapidPublicKey) throw new Error('Push is not configured on the server yet.')
  const permission = await window.Notification.requestPermission()
  if (permission !== 'granted') throw new Error('Notifications are blocked for this site. Allow them in your browser settings.')
  const reg = await navigator.serviceWorker.register('/sw.js')
  await navigator.serviceWorker.ready
  const existing = await reg.pushManager.getSubscription()
  const sub = existing ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(vapidPublicKey) })
  const json = sub.toJSON()
  return { endpoint: json.endpoint, keys: json.keys, deviceLabel: deviceLabel() }
}

export async function unsubscribeThisDevice() {
  const reg = await navigator.serviceWorker?.getRegistration('/sw.js')
  const sub = await reg?.pushManager.getSubscription()
  if (sub) await sub.unsubscribe()
}
