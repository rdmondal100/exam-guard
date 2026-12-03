import { Router, type RequestHandler } from 'express';
import { createAuthController, type AuthControllerDeps } from '../controllers/auth.controller.js';
import { createRecoveryController } from '../controllers/recovery.controller.js';

/** `/auth/*`: needs only the teacher token, except `change` and setting `recovery` (a login too). */
export function authRoutes(deps: AuthControllerDeps, requireLogin: RequestHandler): Router {
  const auth = createAuthController(deps);
  const recovery = createRecoveryController(deps);
  const router = Router();
  router.get('/auth/status', auth.status);
  router.post('/auth/setup', auth.setup);
  router.post('/auth/login', auth.login);
  router.post('/auth/logout', auth.logout);
  router.post('/auth/change', requireLogin, auth.change);
  router.get('/auth/recovery', recovery.questions);
  router.post('/auth/recovery', requireLogin, recovery.set);
  router.post('/auth/recover', recovery.recover);
  return router;
}
