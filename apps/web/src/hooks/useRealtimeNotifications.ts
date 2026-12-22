import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { webEnv } from '@/lib/env';

export function useRealtimeNotifications(enabled: boolean) {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!enabled || !supabase) return;

    let socket: WebSocket | null = null;
    let closed = false;

    async function connect() {
      if (!supabase || closed) return;
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.access_token || closed) return;

      const baseUrl = webEnv.VITE_API_BASE_URL.startsWith('/')
        ? `${window.location.origin}${webEnv.VITE_API_BASE_URL}`
        : webEnv.VITE_API_BASE_URL;
      const wsBase = baseUrl.replace(/^http/, 'ws').replace(/\/$/, '');
      socket = new WebSocket(`${wsBase}/ws?token=${encodeURIComponent(session.access_token)}`);

      socket.onmessage = () => {
        void queryClient.invalidateQueries({ queryKey: ['owner-applications'] });
        void queryClient.invalidateQueries({ queryKey: ['owner-application-detail'] });
        void queryClient.invalidateQueries({ queryKey: ['owner-orders'] });
        void queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
        void queryClient.invalidateQueries({ queryKey: ['admin-applications'] });
        void queryClient.invalidateQueries({ queryKey: ['admin-application-detail'] });
      };
    }

    void connect();

    return () => {
      closed = true;
      if (socket && socket.readyState <= 1) {
        socket.close();
      }
    };
  }, [enabled, queryClient]);
}
