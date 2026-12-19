import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { AuthMeData, Profile, UserRole } from '@quickxerox/shared';
import { apiRequest, ApiClientError } from '@/lib/api';
import { supabase } from '@/lib/supabase';
import { isWebEnvConfigured } from '@/lib/env';

interface AuthContextValue {
  user: AuthMeData['user'] | null;
  profile: Profile | null;
  role: UserRole | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  sessionExpired: boolean;
  authError: string | null;
  signIn: (email: string, password: string) => Promise<UserRole>;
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

  const loadBackendProfile = useCallback(async (): Promise<AuthMeData | null> => {
    if (!supabase) return null;

    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (!session) {
      setUser(null);
      setProfile(null);
      return null;
    }

    try {
      const me = await apiRequest<AuthMeData>('/auth/me');
      setUser(me.user);
      setProfile(me.profile);
      setAuthError(null);
      setSessionExpired(false);
      return me;
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        await supabase.auth.signOut();
        setUser(null);
        setProfile(null);
        setSessionExpired(true);
        setAuthError('Your session has expired. Please sign in again.');
        return null;
      }
      const message =
        err instanceof Error ? err.message : 'Unable to verify your account session.';
      setAuthError(message);
      setUser(null);
      setProfile(null);
      return null;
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

      const me = await loadBackendProfile();
      if (!me) {
        throw new Error('Account profile could not be verified. Please contact support.');
      }

      return me.profile.role;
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
