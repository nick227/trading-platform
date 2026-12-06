import { get } from '../../api/client'

export const getPublication = id => get(`/public/research/findings/${encodeURIComponent(id)}`)
export const getPublicationPrices = id => get(`/public/research/findings/${encodeURIComponent(id)}/prices`)
export const listPublications = (params = {}) => get('/public/research/findings', params)
export const getProfileResearch = handle => get(`/public/profiles/${encodeURIComponent(handle)}/research`)

export const getNetwork = () => get('/public/research/network')
export const getCalendar = (params = {}) => get('/public/research/calendar', params)
export const getAccuracy = () => get('/public/research/accuracy')
export const getSymbolResearch = symbol => get(`/public/research/symbols/${encodeURIComponent(symbol)}`)
