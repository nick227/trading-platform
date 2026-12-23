import { get, post, patch, put, del } from './client.js'

export function getMyMemberProfile() {
  return get('/v2/profiles/me')
}

export function createMyMemberProfile(payload) {
  return post('/v2/profiles/me', payload)
}

export function updateMyMemberProfile(payload) {
  return patch('/v2/profiles/me', payload)
}

export function updateMyMemberPrivacy(payload) {
  return put('/v2/profiles/me/privacy', payload)
}

export function getMemberProfile(handle, period = '30d') {
  return get(`/v2/profiles/${encodeURIComponent(handle)}`, { period })
}

export function getMemberRecaps(handle, limit = 20) {
  return get(`/v2/profiles/${encodeURIComponent(handle)}/recaps`, { limit })
}

export function followMemberProfile(handle) {
  return post(`/v2/profiles/${encodeURIComponent(handle)}/follow`, {})
}

export function unfollowMemberProfile(handle) {
  return del(`/v2/profiles/${encodeURIComponent(handle)}/follow`)
}
