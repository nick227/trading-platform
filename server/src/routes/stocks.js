import { route } from './helpers/routeWrapper.js'
import { listDirectory } from '../services/securities/stockDirectory.js'

export default async function stocksRoutes(app) {
  app.get('/', route(async request => {
    const data = await listDirectory(request.query, { userId: request.user?.id ?? null })
    return { data }
  }))
}
