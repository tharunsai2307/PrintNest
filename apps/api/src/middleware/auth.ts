import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Profile, Shop, UserRole } from '@quickxerox/shared';
import { supabaseAdmin } from '../lib/supabase';
import { AppError } from '../plugins/error-handler';

export interface AuthenticatedContext {
  id: string;
  email: string;
  role: UserRole;
  profile: Profile;
}

declare module 'fastify' {
  interface FastifyRequest {
    authUser?: AuthenticatedContext;
  }
}

function extractBearerToken(request: FastifyRequest): string | null {
  const authHeader = request.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  return token.length > 0 ? token : null;
}

/**
 * Verifies the Supabase JWT and loads the authoritative profile from PostgreSQL.
 */
export async function requireAuth(
  request: FastifyRequest,
  _reply: FastifyReply
): Promise<void> {
  const token = extractBearerToken(request);
  if (!token) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication token is required');
  }

  const { data: userResult, error: authError } = await supabaseAdmin.auth.getUser(token);
  if (authError || !userResult.user) {
    throw new AppError(401, 'INVALID_TOKEN', 'Session is invalid or has expired');
  }

  const { data: profile, error: profileError } = await supabaseAdmin
    .from('profiles')
    .select('*')
    .eq('id', userResult.user.id)
    .maybeSingle<Profile>();

  if (profileError) {
    request.log.error({ err: profileError }, 'Failed to fetch user profile');
    throw new AppError(500, 'PROFILE_LOOKUP_FAILED', 'Unable to verify user profile');
  }

  if (!profile) {
    throw new AppError(403, 'PROFILE_NOT_FOUND', 'User profile is not provisioned');
  }

  if (profile.account_status !== 'ACTIVE') {
    throw new AppError(403, 'ACCOUNT_INACTIVE', 'Your account is not active');
  }

  request.authUser = {
    id: userResult.user.id,
    email: userResult.user.email ?? profile.email,
    role: profile.role,
    profile,
  };
}

/**
 * Enforces that the authenticated user holds one of the allowed platform roles.
 */
export function requireRole(...allowedRoles: UserRole[]) {
  return async (request: FastifyRequest, _reply: FastifyReply): Promise<void> => {
    if (!request.authUser) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
    }
    if (!allowedRoles.includes(request.authUser.role)) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to access this resource');
    }
  };
}

/**
 * Verifies that a shop exists and is owned by the authenticated user.
 * Never trust a client-supplied shop_id without checking ownership.
 */
export async function assertShopOwnership(
  shopId: string,
  ownerId: string
): Promise<Shop> {
  const { data: shop, error } = await supabaseAdmin
    .from('shops')
    .select('*')
    .eq('id', shopId)
    .maybeSingle<Shop>();

  if (error) {
    throw new AppError(500, 'SHOP_LOOKUP_FAILED', 'Unable to verify shop ownership');
  }

  if (!shop || shop.owner_id !== ownerId) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have access to this shop');
  }

  return shop;
}
