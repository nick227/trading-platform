import { createMemoryStore } from './memoryStore.js'
import { createPrismaStore } from './prismaStore.js'

let store = null

export function getStore() {
  if (store) return store
  store = process.env.RESEARCH_STORE === 'memory' ? createMemoryStore() : createPrismaStore()
  return store
}

export function setStore(next) {
  store = next
}
