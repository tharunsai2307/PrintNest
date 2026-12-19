import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Route, Routes } from 'react-router-dom';
import type { ShopApplication, ShopApplicationDetail } from '@quickxerox/shared';
import {
  AlertCircle,
  CreditCard,
  FileCheck2,
  LayoutDashboard,
  ListOrdered,
  Loader2,
  MonitorSmartphone,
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
import { OwnerOverviewPage } from '@/components/owner/OwnerOverviewPage';
import { OwnerOrdersPage } from '@/components/owner/OwnerOrdersPage';
import { OwnerOrderDetailPage } from '@/components/owner/OwnerOrderDetailPage';
import { OwnerPrintQueuePage } from '@/components/owner/OwnerPrintQueuePage';
import { OwnerPaymentsPage } from '@/components/owner/OwnerPaymentsPage';
import { OwnerPricingPage } from '@/components/owner/OwnerPricingPage';
import { OwnerQrPage } from '@/components/owner/OwnerQrPage';
import { OwnerPrintersPage } from '@/components/owner/OwnerPrintersPage';
import { OwnerSettingsPage } from '@/components/owner/OwnerSettingsPage';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

const ownerNavItems: NavItem[] = [
  { label: 'Overview', to: '/owner', icon: LayoutDashboard },
  { label: 'Orders', to: '/owner/orders', icon: ListOrdered },
  { label: 'Print Queue', to: '/owner/print-queue', icon: Printer },
  { label: 'Payments', to: '/owner/payments', icon: CreditCard },
  { label: 'Pricing & Services', to: '/owner/pricing', icon: SlidersHorizontal },
  { label: 'QR Management', to: '/owner/qr', icon: QrCode },
  { label: 'Printer Management', to: '/owner/printers', icon: MonitorSmartphone },
  { label: 'Shop Settings', to: '/owner/settings', icon: Settings },
  { label: 'Shop Application', to: '/owner/application', icon: FileCheck2 },
];

function OwnerApplicationView() {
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

export function OwnerDashboardPage() {
  return (
    <DashboardShell
      portalTitle="Shop Owner Workspace"
      portalBadge="SHOP OWNER"
      navItems={ownerNavItems}
    >
      <Routes>
        <Route index element={<OwnerOverviewPage />} />
        <Route path="orders" element={<OwnerOrdersPage />} />
        <Route path="orders/:id" element={<OwnerOrderDetailPage />} />
        <Route path="print-queue" element={<OwnerPrintQueuePage />} />
        <Route path="payments" element={<OwnerPaymentsPage />} />
        <Route path="pricing" element={<OwnerPricingPage />} />
        <Route path="qr" element={<OwnerQrPage />} />
        <Route path="printers" element={<OwnerPrintersPage />} />
        <Route path="settings" element={<OwnerSettingsPage />} />
        <Route path="application" element={<OwnerApplicationView />} />
      </Routes>
    </DashboardShell>
  );
}
