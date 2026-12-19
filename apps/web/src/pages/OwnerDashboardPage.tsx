import { useQuery } from '@tanstack/react-query';
import { Route, Routes } from 'react-router-dom';
import type { Shop } from '@quickxerox/shared';
import {
  AlertCircle,
  LayoutDashboard,
  Printer,
  QrCode,
  Settings,
  SlidersHorizontal,
  Store,
} from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { DashboardShell, type NavItem } from '@/components/layout/DashboardShell';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

const ownerNavItems: NavItem[] = [
  { label: 'Overview', to: '/owner', icon: LayoutDashboard },
  { label: 'Print Queue', to: '/owner/orders', icon: Printer, badge: 'Phase 3' },
  { label: 'Pricing Matrix', to: '/owner/pricing', icon: SlidersHorizontal, badge: 'Phase 2' },
  { label: 'Counter QR Code', to: '/owner/qr', icon: QrCode, badge: 'Phase 3' },
  { label: 'Shop Settings', to: '/owner/settings', icon: Settings, badge: 'Phase 2' },
];

function OwnerOverview() {
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['owner-shop-me'],
    queryFn: () => apiRequest<{ shop: Shop | null }>('/shops/me'),
  });

  const shop = data?.shop ?? null;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-foreground">Shop Overview</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Manage your independent print shop workspace on QuickXerox.
        </p>
      </div>

      {isLoading ? (
        <Card>
          <CardContent className="flex items-center gap-3 py-10 text-sm text-muted-foreground">
            <div className="h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
            Loading shop profile...
          </CardContent>
        </Card>
      ) : isError ? (
        <Card className="border-red-200">
          <CardContent className="flex items-center gap-3 py-8 text-sm text-red-700">
            <AlertCircle className="h-5 w-5 shrink-0" />
            <span>
              {error instanceof Error ? error.message : 'Unable to load shop information.'}
            </span>
          </CardContent>
        </Card>
      ) : shop ? (
        <div className="grid gap-6 md:grid-cols-2">
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle>{shop.shop_name}</CardTitle>
                <Badge variant={shop.shop_status === 'APPROVED' ? 'success' : 'warning'}>
                  {shop.shop_status}
                </Badge>
              </div>
              <CardDescription>Slug: /{shop.public_slug}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-sm text-muted-foreground">
              <p>
                {shop.address}, {shop.city}, {shop.state} - {shop.pincode}
              </p>
              <p>Contact: {shop.contact_number}</p>
              <p>
                Order intake:{' '}
                <span className="font-medium text-foreground">
                  {shop.is_accepting_orders ? 'Accepting orders' : 'Paused'}
                </span>
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Print Operations</CardTitle>
              <CardDescription>Walk-in orders and counter queue</CardDescription>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              No active print orders. Customer ordering and print queue workflows will be enabled in
              subsequent phases.
            </CardContent>
          </Card>
        </div>
      ) : (
        <Card>
          <CardHeader>
            <div className="flex h-10 w-10 items-center justify-center rounded-md bg-primary/10 text-primary">
              <Store className="h-5 w-5" />
            </div>
            <CardTitle className="pt-2">No shop registered yet</CardTitle>
            <CardDescription>
              Your owner account is authenticated and ready. Shop registration, pricing setup, and
              application submission will be enabled in Phase 2.
            </CardDescription>
          </CardHeader>
        </Card>
      )}
    </div>
  );
}

function OwnerModulePlaceholder({
  title,
  phase,
  description,
}: {
  title: string;
  phase: string;
  description: string;
}) {
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <h2 className="text-xl font-semibold tracking-tight text-foreground">{title}</h2>
        <Badge variant="secondary">{phase}</Badge>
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
              phase="Planned for Phase 3"
              description="Walk-in customer print orders and document queue management are scheduled for Phase 3."
            />
          }
        />
        <Route
          path="pricing"
          element={
            <OwnerModulePlaceholder
              title="Pricing Matrix"
              phase="Planned for Phase 2"
              description="Configurable per-shop pricing across paper sizes, print modes, and sidedness will be managed here in Phase 2."
            />
          }
        />
        <Route
          path="qr"
          element={
            <OwnerModulePlaceholder
              title="Counter QR Code"
              phase="Planned for Phase 3"
              description="Shop-specific QR code generation for walk-in customer ordering will be available after shop approval in Phase 3."
            />
          }
        />
        <Route
          path="settings"
          element={
            <OwnerModulePlaceholder
              title="Shop Settings"
              phase="Planned for Phase 2"
              description="Shop profile registration, operating hours, and location settings will be enabled in Phase 2."
            />
          }
        />
      </Routes>
    </DashboardShell>
  );
}
