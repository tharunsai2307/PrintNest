import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { OwnerOverviewData } from '@quickxerox/shared';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  CreditCard,
  Loader2,
  Printer,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { useRealtimeNotifications } from '@/hooks/useRealtimeNotifications';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

export function OwnerOverviewPage() {
  useRealtimeNotifications(true);

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['owner-overview'],
    queryFn: () => apiRequest<OwnerOverviewData>('/owner/overview'),
  });

  if (isLoading) {
    return (
      <Card>
        <CardContent className="flex items-center gap-3 py-10 text-sm text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin text-primary" />
          Loading shop operations overview...
        </CardContent>
      </Card>
    );
  }

  if (isError || !data) {
    return (
      <Card className="border-red-200">
        <CardContent className="flex items-center gap-3 py-8 text-sm text-red-700">
          <AlertCircle className="h-5 w-5 shrink-0" />
          <span>
            {error instanceof Error ? error.message : 'Unable to load shop overview.'}
          </span>
        </CardContent>
      </Card>
    );
  }

  const statCards = [
    { label: 'Orders Received Today', value: data.ordersToday, icon: Clock },
    { label: 'Awaiting Payment', value: data.awaitingPayment, icon: CreditCard },
    { label: 'Waiting to Print', value: data.waitingToPrint, icon: Printer },
    { label: 'Currently Printing', value: data.currentlyPrinting, icon: Printer },
    { label: 'Ready for Pickup', value: data.readyForPickup, icon: CheckCircle2 },
    { label: 'Completed Orders', value: data.completedOrders, icon: CheckCircle2 },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-foreground">Shop Overview</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Real-time operational summary for your print shop.
          </p>
        </div>
        <div className="flex gap-2">
          <Link to="/owner/orders">
            <Button size="sm">View Orders</Button>
          </Link>
          <Link to="/owner/application">
            <Button size="sm" variant="outline">
              Shop Application
            </Button>
          </Link>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {statCards.map((card) => {
          const Icon = card.icon;
          return (
            <Card key={card.label}>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardDescription>{card.label}</CardDescription>
                <Icon className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-bold text-foreground">{card.value}</p>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Today&apos;s Collected Payments</CardDescription>
            <CardTitle className="text-2xl text-emerald-700">
              ₹{data.collectedTodayInr.toFixed(2)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Verified online &amp; confirmed pay-at-shop payments today
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Pending Payment Amount</CardDescription>
            <CardTitle className="text-2xl text-amber-700">
              ₹{data.pendingPaymentInr.toFixed(2)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Active orders awaiting payment confirmation
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardDescription>Desktop Print Agent</CardDescription>
            {data.printerOnlineCount > 0 ? (
              <Wifi className="h-4 w-4 text-emerald-600" />
            ) : (
              <WifiOff className="h-4 w-4 text-muted-foreground" />
            )}
          </CardHeader>
          <CardContent>
            <p className="text-lg font-semibold text-foreground">
              {data.printerOnlineCount > 0
                ? `${data.printerOnlineCount} Online`
                : 'Offline'}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {data.printerTotalCount} active agent(s) registered
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
