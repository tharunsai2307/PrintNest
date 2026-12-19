import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Route, Routes } from 'react-router-dom';
import type { ShopApplication, ShopApplicationDetail } from '@quickxerox/shared';
import {
  AlertCircle,
  LayoutDashboard,
  Loader2,
  Plus,
  Printer,
  QrCode,
  Settings,
  SlidersHorizontal,
  Store,
} from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { useRealtimeNotifications } from '@/hooks/useRealtimeNotifications';
import { DashboardShell, type NavItem } from '@/components/layout/DashboardShell';
import { ApplicationWizard } from '@/components/owner/ApplicationWizard';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

const ownerNavItems: NavItem[] = [
  { label: 'Shop Application', to: '/owner', icon: LayoutDashboard },
  { label: 'Print Queue', to: '/owner/orders', icon: Printer, badge: 'Phase 3' },
  { label: 'Pricing Matrix', to: '/owner/pricing', icon: SlidersHorizontal, badge: 'Phase 3' },
  { label: 'Counter QR Code', to: '/owner/qr', icon: QrCode, badge: 'Phase 3' },
  { label: 'Shop Settings', to: '/owner/settings', icon: Settings, badge: 'Phase 3' },
];

function OwnerOverview() {
  useRealtimeNotifications(true);
  const queryClient = useQueryClient();

  const appsQuery = useQuery({
    queryKey: ['owner-applications'],
    queryFn: () => apiRequest<{ applications: ShopApplication[] }>('/owner/applications'),
  });

  const latestAppId = appsQuery.data?.applications[0]?.id;

  const detailQuery = useQuery({
    queryKey: ['owner-application-detail', latestAppId],
    queryFn: () => apiRequest<ShopApplicationDetail>(`/owner/applications/${latestAppId}`),
    enabled: Boolean(latestAppId),
  });

  const createDraftMutation = useMutation({
    mutationFn: () =>
      apiRequest<ShopApplicationDetail>('/owner/applications', { method: 'POST' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['owner-applications'] });
      void queryClient.invalidateQueries({ queryKey: ['owner-application-detail'] });
    },
  });

  if (appsQuery.isLoading || (latestAppId && detailQuery.isLoading)) {
    return (
      <Card>
        <CardContent className="flex items-center gap-3 py-10 text-sm text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin text-primary" />
          Loading your shop application...
        </CardContent>
      </Card>
    );
  }

  if (appsQuery.isError || detailQuery.isError) {
    const err = appsQuery.error || detailQuery.error;
    return (
      <Card className="border-red-200">
        <CardContent className="flex items-center gap-3 py-8 text-sm text-red-700">
          <AlertCircle className="h-5 w-5 shrink-0" />
          <span>{err instanceof Error ? err.message : 'Unable to load shop application.'}</span>
        </CardContent>
      </Card>
    );
  }

  if (!latestAppId || !detailQuery.data) {
    return (
      <Card>
        <CardHeader>
          <div className="flex h-10 w-10 items-center justify-center rounded-md bg-primary/10 text-primary">
            <Store className="h-5 w-5" />
          </div>
          <CardTitle className="pt-2">Start Your QuickXerox Shop Application</CardTitle>
          <CardDescription>
            Provide your shop details, location, initial INR pricing, payment info, and
            verification documents. You can save your progress as a draft at any time.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button
            onClick={() => createDraftMutation.mutate()}
            disabled={createDraftMutation.isPending}
          >
            {createDraftMutation.isPending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Initializing Draft...
              </>
            ) : (
              <>
                <Plus className="h-4 w-4" />
                Start Shop Application
              </>
            )}
          </Button>
        </CardContent>
      </Card>
    );
  }

  return <ApplicationWizard detail={detailQuery.data} />;
}

function OwnerModulePlaceholder({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <h2 className="text-xl font-semibold tracking-tight text-foreground">{title}</h2>
        <Badge variant="secondary">Planned for Phase 3</Badge>
      </div>
      <Card>
        <CardContent className="py-10 text-sm text-muted-foreground">{description}</CardContent>
      </Card>
    </div>
  );
}

export function OwnerDashboardPage() {
  return (
    <DashboardShell
      portalTitle="Shop Owner Workspace"
      portalBadge="SHOP OWNER"
      navItems={ownerNavItems}
    >
      <Routes>
        <Route index element={<OwnerOverview />} />
        <Route
          path="orders"
          element={
            <OwnerModulePlaceholder
              title="Print Queue"
              description="Walk-in customer print orders and document queue management are scheduled for Phase 3."
            />
          }
        />
        <Route
          path="pricing"
          element={
            <OwnerModulePlaceholder
              title="Ongoing Pricing Management"
              description="Ongoing post-activation pricing management will be enabled in Phase 3. Initial pricing is configured inside your Shop Application."
            />
          }
        />
        <Route
          path="qr"
          element={
            <OwnerModulePlaceholder
              title="Counter QR Code"
              description="Shop-specific QR code generation for walk-in customer ordering will be enabled after operational activation in Phase 3."
            />
          }
        />
        <Route
          path="settings"
          element={
            <OwnerModulePlaceholder
              title="Operational Settings"
              description="Shop activation and live order intake controls will be enabled in Phase 3."
            />
          }
        />
      </Routes>
    </DashboardShell>
  );
}
