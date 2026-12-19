import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, Route, Routes } from 'react-router-dom';
import type {
  AdminApplicationListItem,
  AdminAuditLog,
  AdminOverviewData,
  Shop,
} from '@quickxerox/shared';
import {
  Activity,
  AlertCircle,
  Ban,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  LayoutDashboard,
  Search,
  Store,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { useRealtimeNotifications } from '@/hooks/useRealtimeNotifications';
import { DashboardShell, type NavItem } from '@/components/layout/DashboardShell';
import { AdminApplicationReview } from '@/components/admin/AdminApplicationReview';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';

const adminNavItems: NavItem[] = [
  { label: 'Overview', to: '/admin', icon: LayoutDashboard },
  { label: 'Pending Applications', to: '/admin/applications', icon: ClipboardCheck },
  { label: 'Approved Shops', to: '/admin/approved-shops', icon: CheckCircle2 },
  { label: 'Active Shops', to: '/admin/active-shops', icon: Store },
  { label: 'Rejected Applications', to: '/admin/rejected', icon: XCircle },
  { label: 'Suspended Shops', to: '/admin/suspended', icon: Ban },
  { label: 'Audit Logs', to: '/admin/audit-logs', icon: FileText },
  { label: 'Operations Health', to: '/admin/operations', icon: Activity },
];

function AdminOverview() {
  useRealtimeNotifications(true);
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['admin-overview'],
    queryFn: () => apiRequest<AdminOverviewData>('/admin/overview'),
  });

  if (isLoading) {
    return (
      <Card>
        <CardContent className="flex items-center gap-3 py-10 text-sm text-muted-foreground">
          <div className="h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          Loading platform overview...
        </CardContent>
      </Card>
    );
  }

  if (isError) {
    return (
      <Card className="border-red-200">
        <CardContent className="flex items-center gap-3 py-8 text-sm text-red-700">
          <AlertCircle className="h-5 w-5 shrink-0" />
          <span>{error instanceof Error ? error.message : 'Unable to load overview.'}</span>
        </CardContent>
      </Card>
    );
  }

  const metrics = [
    { label: 'Pending Review', value: data?.pendingApplications ?? 0 },
    { label: 'Changes Requested', value: data?.changesRequestedApplications ?? 0 },
    { label: 'Approved Shops (Awaiting Activation)', value: data?.approvedShops ?? 0 },
    { label: 'Active Shops', value: data?.activeShops ?? 0 },
    { label: 'Rejected Applications', value: data?.rejectedApplications ?? 0 },
    { label: 'Suspended Shops', value: data?.suspendedShops ?? 0 },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-foreground">
          Platform Overview
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Live shop onboarding and verification metrics across QuickXerox.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {metrics.map((m) => (
          <Card key={m.label}>
            <CardHeader className="pb-2">
              <CardDescription>{m.label}</CardDescription>
              <CardTitle className="text-2xl">{m.value}</CardTitle>
            </CardHeader>
          </Card>
        ))}
      </div>
    </div>
  );
}

function AdminApplicationsList({ defaultStatus = 'ALL' }: { defaultStatus?: string }) {
  const [statusFilter, setStatusFilter] = useState(defaultStatus);
  const [search, setSearch] = useState('');

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['admin-applications', statusFilter, search],
    queryFn: () => {
      const params = new URLSearchParams();
      if (statusFilter !== 'ALL') params.set('status', statusFilter);
      if (search.trim()) params.set('search', search.trim());
      const qs = params.toString();
      return apiRequest<{ applications: AdminApplicationListItem[] }>(
        `/admin/applications${qs ? `?${qs}` : ''}`
      );
    },
  });

  const apps = data?.applications ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative min-w-[240px] flex-1">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            className="pl-9"
            placeholder="Search by shop name, reference, city, or owner email..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select
          className="h-10 rounded-md border bg-card px-3 text-sm"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="ALL">All Statuses</option>
          <option value="PENDING_REVIEW">Pending Review</option>
          <option value="CHANGES_REQUESTED">Changes Requested</option>
          <option value="APPROVED">Approved</option>
          <option value="REJECTED">Rejected</option>
          <option value="DRAFT">Draft</option>
        </select>
      </div>

      {isLoading ? (
        <Card>
          <CardContent className="py-10 text-sm text-muted-foreground">
            Loading applications...
          </CardContent>
        </Card>
      ) : isError ? (
        <Card className="border-red-200">
          <CardContent className="py-8 text-sm text-red-700">
            {error instanceof Error ? error.message : 'Unable to load applications.'}
          </CardContent>
        </Card>
      ) : apps.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            No matching shop applications found.
          </CardContent>
        </Card>
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b bg-muted/40 text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Reference</th>
                  <th className="px-4 py-3">Shop</th>
                  <th className="px-4 py-3">Owner</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {apps.map((item) => (
                  <tr key={item.id} className="hover:bg-muted/20">
                    <td className="px-4 py-3 font-mono text-xs">{item.reference_number}</td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-foreground">{item.shop_name}</p>
                      <p className="text-xs text-muted-foreground">
                        {item.city}, {item.state}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <p>{item.owner_name}</p>
                      <p className="text-xs text-muted-foreground">{item.owner_email}</p>
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        variant={
                          item.application_status === 'APPROVED'
                            ? 'success'
                            : item.application_status === 'REJECTED'
                              ? 'destructive'
                              : 'warning'
                        }
                      >
                        {item.application_status}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link to={`/admin/applications/${item.id}`}>
                        <Button size="sm" variant="outline">
                          Review
                        </Button>
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}

function AdminShopsByStatus({ status, title }: { status: string; title: string }) {
  const queryClient = useQueryClient();
  const [suspendTargetId, setSuspendTargetId] = useState<string | null>(null);
  const [suspendRemarks, setSuspendRemarks] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['admin-shops', status],
    queryFn: () => apiRequest<{ shops: Shop[] }>(`/admin/shops?status=${status}`),
  });

  const activateMutation = useMutation({
    mutationFn: (shopId: string) =>
      apiRequest(`/admin/shops/${shopId}/activate`, { method: 'POST', body: JSON.stringify({}) }),
    onSuccess: () => {
      setActionError(null);
      void queryClient.invalidateQueries({ queryKey: ['admin-shops'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-audit-logs'] });
    },
    onError: (err) => {
      setActionError(err instanceof Error ? err.message : 'Unable to activate shop.');
    },
  });

  const suspendMutation = useMutation({
    mutationFn: ({ shopId, remarks }: { shopId: string; remarks: string }) =>
      apiRequest(`/admin/shops/${shopId}/suspend`, {
        method: 'POST',
        body: JSON.stringify({ remarks }),
      }),
    onSuccess: () => {
      setSuspendTargetId(null);
      setSuspendRemarks('');
      setActionError(null);
      void queryClient.invalidateQueries({ queryKey: ['admin-shops'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-audit-logs'] });
    },
    onError: (err) => {
      setActionError(err instanceof Error ? err.message : 'Unable to suspend shop.');
    },
  });

  const shops = data?.shops ?? [];

  return (
    <div className="space-y-4">
      <h2 className="text-xl font-semibold tracking-tight text-foreground">{title}</h2>
      {actionError ? (
        <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {actionError}
        </div>
      ) : null}
      {isLoading ? (
        <Card>
          <CardContent className="py-10 text-sm text-muted-foreground">Loading shops...</CardContent>
        </Card>
      ) : shops.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            <Store className="mx-auto mb-2 h-6 w-6 text-muted-foreground" />
            No shops with status {status}.
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {shops.map((s) => (
            <Card key={s.id}>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle className="text-base">{s.shop_name}</CardTitle>
                  <Badge
                    variant={
                      s.shop_status === 'ACTIVE' || s.shop_status === 'APPROVED'
                        ? 'success'
                        : 'destructive'
                    }
                  >
                    {s.shop_status}
                  </Badge>
                </div>
                <CardDescription>
                  {s.city}, {s.state} - {s.pincode}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-xs text-muted-foreground">
                <p>Accepting orders: {s.is_accepting_orders ? 'Yes' : 'No'}</p>
                <div className="flex flex-wrap gap-2">
                  {s.shop_status === 'APPROVED' ? (
                    <Button
                      size="sm"
                      disabled={activateMutation.isPending}
                      onClick={() => activateMutation.mutate(s.id)}
                    >
                      Activate Shop
                    </Button>
                  ) : null}
                  {s.shop_status === 'ACTIVE' || s.shop_status === 'APPROVED' ? (
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => setSuspendTargetId(s.id)}
                    >
                      Suspend
                    </Button>
                  ) : null}
                </div>
                {suspendTargetId === s.id ? (
                  <div className="space-y-2 rounded border bg-background p-3">
                    <Input
                      placeholder="Reason for suspension (min 5 chars)"
                      value={suspendRemarks}
                      onChange={(e) => setSuspendRemarks(e.target.value)}
                    />
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={suspendMutation.isPending}
                        onClick={() =>
                          suspendMutation.mutate({ shopId: s.id, remarks: suspendRemarks })
                        }
                      >
                        Confirm Suspend
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setSuspendTargetId(null);
                          setSuspendRemarks('');
                        }}
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

function AdminAuditLogsView() {
  const { data, isLoading } = useQuery({
    queryKey: ['admin-audit-logs'],
    queryFn: () => apiRequest<{ logs: AdminAuditLog[] }>('/admin/audit-logs'),
  });

  const logs = data?.logs ?? [];

  return (
    <div className="space-y-4">
      <h2 className="text-xl font-semibold tracking-tight text-foreground">
        Administrator Audit Logs
      </h2>
      {isLoading ? (
        <Card>
          <CardContent className="py-10 text-sm text-muted-foreground">
            Loading audit logs...
          </CardContent>
        </Card>
      ) : logs.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            No administrative actions recorded yet.
          </CardContent>
        </Card>
      ) : (
        <Card>
          <div className="divide-y">
            {logs.map((log) => (
              <div key={log.id} className="flex items-start justify-between gap-4 px-4 py-3 text-sm">
                <div>
                  <p className="font-medium text-foreground">{log.action}</p>
                  <p className="text-xs text-muted-foreground">
                    Target: {log.target_type} {log.target_id ?? ''}
                  </p>
                  {log.remarks ? (
                    <p className="mt-0.5 text-xs text-muted-foreground">{log.remarks}</p>
                  ) : null}
                </div>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {new Date(log.created_at).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}

function AdminOperationsView() {
  const { data, isLoading } = useQuery({
    queryKey: ['admin-operations'],
    queryFn: () =>
      apiRequest<{
        apiStatus: string;
        databaseConnected: boolean;
        storageAvailable: boolean;
        redisConnected: boolean;
        paymentProviderConfigured: boolean;
        cleanupWorker: {
          enabled: boolean;
          lastRunAt: string | null;
          lastRunError: string | null;
          totalDeletedCount: number;
        };
        pendingCleanupFiles: number;
        failedCleanupFiles: number;
        onlinePrintAgents: number;
        totalActivePrintAgents: number;
        failedPrintJobs: number;
        failedWebhooks: number;
      }>('/admin/operations'),
    refetchInterval: 15000,
  });

  if (isLoading || !data) {
    return (
      <Card>
        <CardContent className="py-10 text-sm text-muted-foreground">
          Loading operational health...
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <h2 className="text-xl font-semibold tracking-tight text-foreground">
        Operational Health &amp; Monitoring
      </h2>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Core Services</CardDescription>
            <CardTitle className="text-base">
              DB: {data.databaseConnected ? 'Connected' : 'Error'} &middot; Storage:{' '}
              {data.storageAvailable ? 'Available' : 'Error'}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Redis: {data.redisConnected ? 'Connected' : 'Disabled (In-Memory)'} &middot; Razorpay:{' '}
            {data.paymentProviderConfigured ? 'Configured' : 'Unconfigured'}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Zero-Persistent-Document Cleanup</CardDescription>
            <CardTitle className="text-base">
              {data.cleanupWorker.enabled ? 'Worker Running' : 'Stopped'}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Pending: {data.pendingCleanupFiles} &middot; Failed: {data.failedCleanupFiles} &middot;
            Deleted (session): {data.cleanupWorker.totalDeletedCount}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Print Agents &amp; Webhooks</CardDescription>
            <CardTitle className="text-base">
              {data.onlinePrintAgents}/{data.totalActivePrintAgents} Agents Online
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Failed Print Jobs: {data.failedPrintJobs} &middot; Failed Webhooks:{' '}
            {data.failedWebhooks}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export function AdminDashboardPage() {
  return (
    <DashboardShell
      portalTitle="Platform Admin Console"
      portalBadge="PLATFORM ADMIN"
      navItems={adminNavItems}
    >
      <Routes>
        <Route index element={<AdminOverview />} />
        <Route
          path="applications"
          element={<AdminApplicationsList defaultStatus="PENDING_REVIEW" />}
        />
        <Route path="applications/:id" element={<AdminApplicationReview />} />
        <Route
          path="approved-shops"
          element={<AdminShopsByStatus status="APPROVED" title="Approved Shops (Awaiting Activation)" />}
        />
        <Route
          path="active-shops"
          element={<AdminShopsByStatus status="ACTIVE" title="Active Shops" />}
        />
        <Route
          path="rejected"
          element={<AdminApplicationsList defaultStatus="REJECTED" />}
        />
        <Route
          path="suspended"
          element={<AdminShopsByStatus status="SUSPENDED" title="Suspended Shops" />}
        />
        <Route path="audit-logs" element={<AdminAuditLogsView />} />
        <Route path="operations" element={<AdminOperationsView />} />
      </Routes>
    </DashboardShell>
  );
}
