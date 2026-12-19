import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { PublicOrderTracking } from '@quickxerox/shared';
import { AlertCircle, Loader2, MapPin, Phone, Printer, RefreshCw } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export function OrderTrackingPage() {
  const { token } = useParams<{ token: string }>();

  const trackQuery = useQuery({
    queryKey: ['public-order-track', token],
    queryFn: () =>
      apiRequest<
        PublicOrderTracking & {
          status_history?: Array<{
            to_status: string;
            remarks: string | null;
            created_at: string;
          }>;
          receipt?: {
            receipt_number: string;
            issued_at: string;
            amount_paid: number;
            payment_method: string;
          } | null;
        }
      >(`/public/orders/track/${token}`),
    enabled: Boolean(token),
    refetchInterval: 10000,
  });

  if (trackQuery.isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-4">
        <div className="flex items-center gap-3 text-sm text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin text-primary" />
          Loading order status...
        </div>
      </div>
    );
  }

  if (trackQuery.isError || !trackQuery.data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-4">
        <Card className="w-full max-w-md text-center">
          <CardHeader>
            <AlertCircle className="mx-auto h-8 w-8 text-destructive" />
            <CardTitle className="pt-2">Tracking Link Invalid</CardTitle>
            <CardDescription>
              {trackQuery.error instanceof Error
                ? trackQuery.error.message
                : 'Unable to find order for this tracking link.'}
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  const order = trackQuery.data;

  return (
    <div className="min-h-screen bg-background px-4 py-8">
      <div className="mx-auto max-w-lg space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <Printer className="h-4 w-4" />
            </div>
            <span className="text-sm font-semibold">QuickXerox Order Tracker</span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void trackQuery.refetch()}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </Button>
        </div>

        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardDescription>Order Number</CardDescription>
                <CardTitle className="font-mono text-xl">{order.order_number}</CardTitle>
              </div>
              <Badge variant="warning">{order.order_status}</Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Payment Method</span>
              <span>{order.payment_method.replace(/_/g, ' ')}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Payment Status</span>
              <Badge variant="outline">{order.payment_status}</Badge>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Submitted</span>
              <span>{new Date(order.created_at).toLocaleString()}</span>
            </div>
            <div className="flex justify-between border-t pt-2 font-semibold">
              <span>Total Amount</span>
              <span>₹{order.total_amount.toFixed(2)}</span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">{order.shop.shop_name}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1.5 text-xs text-muted-foreground">
            <p className="flex items-start gap-2">
              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
              <span>
                {order.shop.address}, {order.shop.city}
              </span>
            </p>
            <p className="flex items-center gap-2">
              <Phone className="h-3.5 w-3.5 shrink-0 text-primary" />
              <span>{order.shop.contact_number}</span>
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Submitted Print Items</CardTitle>
          </CardHeader>
          <CardContent className="divide-y text-xs">
            {order.items.map((item) => (
              <div key={item.id} className="flex justify-between py-2.5">
                <div>
                  <p className="font-medium text-foreground">{item.original_filename}</p>
                  <p className="text-muted-foreground">
                    {item.paper_size} &middot; {item.print_mode} &middot; {item.sidedness} &middot;{' '}
                    {item.copies} copy &middot; Pages: {item.page_selection}
                  </p>
                </div>
                <span className="font-semibold">₹{item.line_total.toFixed(2)}</span>
              </div>
            ))}
          </CardContent>
        </Card>

        {order.receipt ? (
          <Card className="border-emerald-200 bg-emerald-50">
            <CardContent className="py-4 text-xs text-emerald-900">
              <p className="font-semibold">Payment Receipt: {order.receipt.receipt_number}</p>
              <p className="mt-1">
                Paid ₹{Number(order.receipt.amount_paid).toFixed(2)} ({order.receipt.payment_method})
              </p>
            </CardContent>
          </Card>
        ) : null}

        {order.status_history && order.status_history.length > 0 ? (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Order Progress</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              {order.status_history.map((h, i) => (
                <div key={i} className="flex justify-between border-l-2 border-primary/40 pl-3 py-1">
                  <div>
                    <p className="font-medium text-foreground">{h.to_status}</p>
                    {h.remarks ? <p className="text-muted-foreground">{h.remarks}</p> : null}
                  </div>
                  <span className="text-muted-foreground">
                    {new Date(h.created_at).toLocaleString()}
                  </span>
                </div>
              ))}
            </CardContent>
          </Card>
        ) : null}
      </div>
    </div>
  );
}
