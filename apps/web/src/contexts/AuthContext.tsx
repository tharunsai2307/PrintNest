import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { AuthMeData, Profile, RegisterOwnerInput, UserRole } from '@quickxerox/shared';
import { apiRequest, ApiClientError } from '@/lib/api';
import { supabase } from '@/lib/supabase';
import { isWebEnvConfigured } from '@/lib/env';

interface RegisterResult {
  requiresEmailVerification: boolean;
}

interface AuthContextValue {
  user: AuthMeData['user'] | null;
  profile: Profile | null;
  role: UserRole | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  sessionExpired: boolean;
  authError: string | null;
  signIn: (email: string, password: string) => Promise<UserRole>;
  registerOwner: (input: RegisterOwnerInput) => Promise<RegisterResult>;
  signOut: () => Promise<void>;
  clearSessionNotice: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthMeData['user'] | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [sessionExpired, setSessionExpired] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const loadBackendProfile = useCallback(async (): Promise<{
    data: AuthMeData | null;
    error: string | null;
  }> => {
    if (!supabase) return { data: null, error: 'Supabase is not configured.' };

    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (!session) {
      setUser(null);
      setProfile(null);
      return { data: null, error: 'No active session found after sign-in.' };
    }

    try {
      const me = await apiRequest<AuthMeData>('/auth/me');
      setUser(me.user);
      setProfile(me.profile);
      setAuthError(null);
      setSessionExpired(false);
      return { data: me, error: null };
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        await supabase.auth.signOut();
        setUser(null);
        setProfile(null);
        setSessionExpired(true);
        const msg = 'Your session has expired. Please sign in again.';
        setAuthError(msg);
        return { data: null, error: msg };
      }
      const message =
        err instanceof Error ? err.message : 'Unable to verify your account session.';
      setAuthError(message);
      setUser(null);
      setProfile(null);
      return { data: null, error: message };
    }
  }, []);

  useEffect(() => {
    let mounted = true;

    async function init() {
      if (!isWebEnvConfigured || !supabase) {
        if (mounted) setIsLoading(false);
        return;
      }
      await loadBackendProfile();
      if (mounted) setIsLoading(false);
    }

    void init();

    if (!supabase) return;

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (!mounted) return;
      if (event === 'SIGNED_OUT') {
        setUser(null);
        setProfile(null);
      } else if (event === 'TOKEN_REFRESHED' || event === 'SIGNED_IN') {
        void loadBackendProfile();
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [loadBackendProfile]);

  const signIn = useCallback(
    async (email: string, password: string): Promise<UserRole> => {
      if (!supabase) {
        throw new Error('Authentication is not configured. Check your environment variables.');
      }
      setAuthError(null);
      setSessionExpired(false);

      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        throw new Error(error.message);
      }

      const result = await loadBackendProfile();
      if (!result.data) {
        throw new Error(
          result.error ??
            'Unable to reach API or verify account profile. Check CORS_ORIGIN and VITE_API_BASE_URL.'
        );
      }

      return result.data.profile.role;
    },
    [loadBackendProfile]
  );

  const registerOwner = useCallback(
    async (input: RegisterOwnerInput): Promise<RegisterResult> => {
      if (!supabase) {
        throw new Error('Authentication is not configured. Check your environment variables.');
      }
      setAuthError(null);

      // Role is never accepted from client; DB trigger assigns SHOP_OWNER
      const { data, error } = await supabase.auth.signUp({
        email: input.email,
        password: input.password,
        options: {
          emailRedirectTo: `${window.location.origin}/login`,
          data: {
            full_name: input.full_name,
            phone: input.phone,
          },
        },
      });

      if (error) {
        throw new Error(error.message);
      }

      // Supabase returns an obfuscated user with empty identities if email already exists
      if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        throw new Error('An account with this email address already exists. Please sign in.');
      }

      if (data.session) {
        await loadBackendProfile();
        return { requiresEmailVerification: false };
      }

      return { requiresEmailVerification: true };
    },
    [loadBackendProfile]
  );

  const signOut = useCallback(async () => {
    if (supabase) {
      await supabase.auth.signOut();
    }
    setUser(null);
    setProfile(null);
    setSessionExpired(false);
    setAuthError(null);
  }, []);

  const clearSessionNotice = useCallback(() => {
    setSessionExpired(false);
    setAuthError(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        role: profile?.role ?? null,
        isLoading,
        isAuthenticated: Boolean(user && profile),
        sessionExpired,
        authError,
        signIn,
        registerOwner,
        signOut,
        clearSessionNotice,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
