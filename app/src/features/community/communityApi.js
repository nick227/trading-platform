import { del, get, patch, post } from '../../api/client'
import { ANALYST_HANDLES } from '../../ui/research/analysts'
import { canonicalHandle } from './paths'

export const PROFILE_KIND_LABEL = Object.freeze({
  platform_personality: 'Analyst',
  member: 'Community member',
  agent: 'Research Partner'
})

export const AUDIENCE_LABEL = Object.freeze({
  person: 'Person',
  ai: 'AI',
  rules: 'Rules'
})

export function profileAudience(profile) {
  if (!profile || profile.profileKind === 'member') return 'person'
  if (profile.profileKind === 'agent') return 'ai'
  const tags = Array.isArray(profile.methodologyTags) ? profile.methodologyTags : []
  if (tags.includes('Rules-based')) return 'rules'
  return 'ai'
}

/**
 * One of the eight AI analysts. Platform strategy bots share the platform profile kind (it is
 * what lets members follow and sync them) but are rules, not analysts. Temporary: decided by the
 * hardcoded roster until the server states the classification (see ui/research/analysts.js).
 */
export const isAnalystProfile = profile =>
  profile?.profileKind === 'platform_personality' && ANALYST_HANDLES.has(canonicalHandle(profile.handle))

export const SLOT_CATEGORY_LABEL = Object.freeze({
  research: 'Research',
  execution: 'Execution',
  risk_guard: 'Risk guard'
})

export function loadPublicProfiles(kind = null) {
  return get('/public/profiles', kind ? { kind } : {})
}

export function loadFollowedProfiles() {
  return get('/community/following')
}

export function loadPublicProfile(handle, { signal } = {}) {
  const clean = String(handle ?? '').trim().replace(/^@/, '')
  return get(`/public/profiles/${encodeURIComponent(clean)}`, {}, { signal })
}

/** Methodology and persistent research state for a platform personality. */
export function loadProfileResearch(handle) {
  const clean = String(handle ?? '').trim().replace(/^@/, '')
  return get(`/public/profiles/${encodeURIComponent(clean)}/research`)
}

export function loadProfileResearchHistory(handle) {
  const clean = String(handle ?? '').trim().replace(/^@/, '')
  return get(`/public/profiles/${encodeURIComponent(clean)}/research/history`)
}

export function followPublicProfile(handle) {
  const clean = String(handle ?? '').trim().replace(/^@/, '')
  return post(`/community/profiles/${encodeURIComponent(clean)}/follow`, {})
}

export function listProfileConversation(handle) {
  const clean = String(handle ?? '').trim().replace(/^@/, '')
  return get(`/community/profiles/${encodeURIComponent(clean)}/converse`)
}

export function startProfileConversation(handle, question) {
  const clean = String(handle ?? '').trim().replace(/^@/, '')
  return post(`/community/profiles/${encodeURIComponent(clean)}/converse`, { question })
}

export function syncPersonality(handle, payload) {
  const clean = String(handle ?? '').trim().replace(/^@/, '')
  return post(`/community/profiles/${encodeURIComponent(clean)}/sync`, payload)
}

export function unsyncPersonality(handle) {
  const clean = String(handle ?? '').trim().replace(/^@/, '')
  return del(`/community/profiles/${encodeURIComponent(clean)}/sync`)
}

export function importResearchSchedule(packageId, payload) {
  return post(`/community/schedules/${encodeURIComponent(packageId)}/sync`, payload)
}

export function customizeImportedSchedule(packageId, payload) {
  return post(`/community/schedules/${encodeURIComponent(packageId)}/customize`, payload)
}

export function queueTodayResearch() {
  return post('/community/calendar/research-admissions', {})
}

export function unfollowPublicProfile(handle) {
  const clean = String(handle ?? '').trim().replace(/^@/, '')
  return del(`/community/profiles/${encodeURIComponent(clean)}/follow`)
}

export function loadCommunityWorkspace({ signal } = {}) {
  return get('/community/workspace', {}, { signal })
}

export function loadCommunityCalendar(month = null) {
  return get('/community/calendar', month ? { month } : {})
}

export function loadProfileCalendar(handle, month = null) {
  const clean = String(handle ?? '').trim().replace(/^@/, '')
  return get(`/public/profiles/${encodeURIComponent(clean)}/calendar`, month ? { month } : {})
}

export function loadOwnedSchedules() {
  return get('/community/installations')
}

export function updateOwnedSchedule(installationId, payload) {
  return patch(`/community/installations/${encodeURIComponent(installationId)}`, payload)
}

export function loadCompletedResearch(sessionId) {
  return get(`/community/calendar/research/${encodeURIComponent(sessionId)}`)
}

export function createCommunityProfile(payload) {
  return post('/community/profiles', payload)
}

export function updateCommunityProfile(profileId, payload) {
  return patch(`/community/profiles/${encodeURIComponent(profileId)}`, payload)
}

export function sealPublishedAgentSnapshot(payload) {
  return post('/community/agent-snapshots', payload)
}

export function publishCommunityResearch(payload) {
  return post('/community/publications', payload)
}

export function createCommunitySchedule(payload) {
  return post('/community/schedules', payload)
}

export function loadOwnedBuyLists() {
  return get('/community/buy-lists')
}

export function loadBuyList(id) {
  return get(`/community/buy-lists/${encodeURIComponent(id)}`)
}

export function createBuyList(payload) {
  return post('/community/buy-lists', payload)
}

export function updateBuyList(id, payload) {
  return patch(`/community/buy-lists/${encodeURIComponent(id)}`, payload)
}

export function publishBuyList(id, payload) {
  return post(`/community/buy-lists/${encodeURIComponent(id)}/publish`, payload)
}

export function loadPublishedBuyLists() {
  return get('/public/buy-lists')
}

export function loadPublishedBuyList(id) {
  return get(`/public/buy-lists/${encodeURIComponent(id)}`)
}

export function loadMySyncs() {
  return get('/community/syncs')
}

export function loadSavedLists() {
  return get('/community/saved-buy-lists')
}

export function savePublishedList(id) {
  return post(`/community/buy-lists/${encodeURIComponent(id)}/save`, {})
}

export function unsavePublishedList(id) {
  return del(`/community/buy-lists/${encodeURIComponent(id)}/save`)
}
