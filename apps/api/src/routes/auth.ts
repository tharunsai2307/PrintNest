import type { FastifyInstance } from 'fastify';
import type { AuthMeData } from '@quickxerox/shared';
import { requireAuth } from '../middleware/auth';
import { sendSuccess } from '../lib/response';

export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    '/auth/me',
    { preHandler: [requireAuth] },
    async (request, reply) => {
      const authUser = request.authUser!;
      const payload: AuthMeData = {
        user: {
          id: authUser.id,
          email: authUser.email,
        },
        profile: authUser.profile,
      };
      return sendSuccess(reply, payload);
    }
  );
}
