import baseRoutes from '../modules/base/routes/index.js'
import bioRoutes from '../modules/bio/routes/index.js'
import googleRoutes from '../modules/google/routes/index.js'

const modulesRoutes = [
  ...baseRoutes,
  ...googleRoutes,
  ...bioRoutes,
]

export default modulesRoutes
export {modulesRoutes}
