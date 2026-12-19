import type { FastifyInstance } from 'fastify';
import type { Profile } from '@quickxerox/shared';
import { supabaseAdmin } from '../lib/supabase';
import { wsHub } from '../lib/websocket';

export async function wsRoutes(app: FastifyInstance): Promise<void> {
  app.get('/ws', { websocket: true }, async (socket, request) => {
    const { token } = request.query as { token?: string };
    if (!token) {
      socket.close(4001, 'Authentication token required');
      return;
    }

    const { data: userResult, error } = await supabaseAdmin.auth.getUser(token);
    if (error || !userResult.user) {
      socket.close(4001, 'Invalid or expired token');
      return;
    }

    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('role, account_status')
      .eq('id', userResult.user.id)
      .maybeSingle<Pick<Profile, 'role' | 'account_status'>>();

    if (!profile || profile.account_status !== 'ACTIVE') {
      socket.close(4003, 'Account not active');
      return;
    }

    wsHub.register(socket, userResult.user.id, profile.role);
  });
}
