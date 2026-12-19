import { useQuery } from '@tanstack/react-query';
import { Route, Routes } from 'react-router-dom';
import type { AdminOverviewData } from '@quickxerox/shared';
import {
  AlertCircle,
  ClipboardCheck,
  FileText,
  LayoutDashboard,
  Store,
} from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { DashboardShell, type NavItem } from '@/components/layout/DashboardShell';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

const adminNavItems: NavItem[] = [
  { label: 'Overview', to: '/admin', icon: LayoutDashboard },
  { label: 'Shop Applications', to: '/admin/applications', icon: ClipboardCheck, badge: 'Phase 2' },
  { label: 'Registered Shops', to: '/admin/shops', icon: Store, badge: 'Phase 2' },
  { label: 'Audit Logs', to: '/admin/audit-logs', icon: FileText, badge: 'Phase 2' },
];

function AdminOverview() {
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['admin-overview'],
    queryFn: () => apiRequest<AdminOverviewData>('/admin/overview'),
  });

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-foreground">
          Platform Administration
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Governance, shop onboarding review, and platform access control.
        </p>
      </div>

      {isLoading ? (
        <Card>
          <CardContent className="flex items-center gap-3 py-10 text-sm text-muted-foreground">
            <div className="h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
            Loading platform overview...
          </CardContent>
        </Card>
      ) : isError ? (
        <Card className="border-red-200">
          <CardContent className="flex items-center gap-3 py-8 text-sm text-red-700">
            <AlertCircle className="h-5 w-5 shrink-0" />
            <span>
              {error instanceof Error ? error.message : 'Unable to load platform overview.'}
            </span>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-3">
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Registered Shops</CardDescription>
              <CardTitle className="text-2xl">{data?.totalShops ?? 0}</CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              Total shop records in database
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Pending Applications</CardDescription>
              <CardTitle className="text-2xl">{data?.pendingApplications ?? 0}</CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              Awaiting administrator review
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Active Shop Owners</CardDescription>
              <CardTitle className="text-2xl">{data?.activeOwners ?? 0}</CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              Provisioned owner accounts
            </CardContent>
          </Card>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Phase 1 Governance Foundation</CardTitle>
          <CardDescription>
            Admin routes and API endpoints are isolated behind PLATFORM_ADMIN role verification.
            Application review and shop approval workflows will be implemented in Phase 2.
          </CardDescription>
        </CardHeader>
      </Card>
    </div>
  );
}

function AdminModulePlaceholder({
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
        <Badge variant="secondary">Planned for Phase 2</Badge>
      </div>
      <Card>
        <CardContent className="py-10 text-sm text-muted-foreground">{description}</CardContent>
      </Card>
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
          element={
            <AdminModulePlaceholder
              title="Shop Applications"
              description="Review, approve, or reject submitted shop onboarding applications in Phase 2."
            />
          }
        />
        <Route
          path="shops"
          element={
            <AdminModulePlaceholder
              title="Registered Shops"
              description="Directory of all registered print shops, status controls, and tenant oversight in Phase 2."
            />
          }
        />
        <Route
          path="audit-logs"
          element={
            <AdminModulePlaceholder
              title="Admin Audit Logs"
              description="Immutable log of administrative approvals, rejections, and account actions in Phase 2."
            />
          }
        />
      </Routes>
    </DashboardShell>
  );
}
