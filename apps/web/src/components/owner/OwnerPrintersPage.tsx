import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { PrintAgent } from '@quickxerox/shared';
import { Copy, KeyRound, Loader2, Plus, Trash2, Wifi, WifiOff } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';

export function OwnerPrintersPage() {
  const queryClient = useQueryClient();
  const [agentName, setAgentName] = useState('');
  const [machineName, setMachineName] = useState('');
  const [newCredential, setNewCredential] = useState<string | null>(null);

  const agentsQuery = useQuery({
    queryKey: ['owner-print-agents'],
    queryFn: () => apiRequest<{ agents: PrintAgent[] }>('/owner/print-agents'),
  });

  const registerMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ agent: PrintAgent; credential: string }>('/owner/print-agents', {
        method: 'POST',
        body: JSON.stringify({
          agent_name: agentName,
          machine_name: machineName.trim() || undefined,
        }),
      }),
    onSuccess: (res) => {
      setNewCredential(res.credential);
      setAgentName('');
      setMachineName('');
      void queryClient.invalidateQueries({ queryKey: ['owner-print-agents'] });
    },
  });

  const revokeMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/owner/print-agents/${id}/revoke`, { method: 'POST' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['owner-print-agents'] });
    },
  });

  function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    if (!agentName.trim()) return;
    registerMutation.mutate();
  }

  const agents = agentsQuery.data?.agents ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-foreground">
          Printer &amp; Desktop Agent Management
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Register your shop&apos;s Windows Desktop Print Agent to receive print jobs securely.
        </p>
      </div>

      <Card className="max-w-xl">
        <CardHeader>
          <CardTitle className="text-base">Register New Windows Print Agent</CardTitle>
          <CardDescription>
            Generates a revocable, shop-scoped credential encrypted with Windows DPAPI on the
            agent PC.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={handleRegister} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="agent_name">Agent Name *</Label>
                <Input
                  id="agent_name"
                  value={agentName}
                  onChange={(e) => setAgentName(e.target.value)}
                  placeholder="Counter PC #1"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="machine_name">Windows Machine Name</Label>
                <Input
                  id="machine_name"
                  value={machineName}
                  onChange={(e) => setMachineName(e.target.value)}
                  placeholder="SHOP-DESKTOP-01"
                />
              </div>
            </div>
            <Button type="submit" size="sm" disabled={registerMutation.isPending}>
              <Plus className="h-4 w-4" />
              Generate Agent Credential
            </Button>
          </form>

          {newCredential ? (
            <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <p className="flex items-center gap-1.5 font-semibold">
                <KeyRound className="h-4 w-4" />
                Copy this credential now — it will not be shown again:
              </p>
              <div className="mt-2 flex items-center gap-2">
                <code className="flex-1 break-all rounded bg-white px-2 py-1 font-mono text-xs">
                  {newCredential}
                </code>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void navigator.clipboard.writeText(newCredential)}
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copy
                </Button>
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Registered Agents</CardTitle>
        </CardHeader>
        <CardContent>
          {agentsQuery.isLoading ? (
            <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading agents...
            </div>
          ) : agents.length === 0 ? (
            <p className="py-6 text-sm text-muted-foreground">
              No desktop print agents registered. You can still use Browser Print on any order.
            </p>
          ) : (
            <div className="divide-y">
              {agents.map((agent) => (
                <div
                  key={agent.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      {agent.is_online ? (
                        <Wifi className="h-4 w-4 text-emerald-600" />
                      ) : (
                        <WifiOff className="h-4 w-4 text-muted-foreground" />
                      )}
                      <span className="font-medium">{agent.agent_name}</span>
                      <Badge variant={agent.is_active ? 'outline' : 'destructive'}>
                        {agent.is_active ? (agent.is_online ? 'Online' : 'Offline') : 'Revoked'}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Token: {agent.credential_prefix}... &middot; Printers:{' '}
                      {agent.printers?.length > 0 ? agent.printers.join(', ') : 'None reported'}
                    </p>
                  </div>
                  {agent.is_active ? (
                    <Button
                      size="sm"
                      variant="destructive"
                      disabled={revokeMutation.isPending}
                      onClick={() => revokeMutation.mutate(agent.id)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Revoke
                    </Button>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
