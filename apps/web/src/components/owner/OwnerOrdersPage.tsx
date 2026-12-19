import { useQuery } from '@tanstack/react-query';
import type { OrderSummary } from '@quickxerox/shared';
import { AlertCircle, Loader2, Printer } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { useRealtimeNotifications } from '@/hooks/useRealtimeNotifications';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

export function OwnerOrdersPage() {
  useRealtimeNotifications(true);

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['owner-orders'],
    queryFn: () => apiRequest<{ orders: OrderSummary[] }>('/owner/orders'),
  });

  const orders = data?.orders ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-foreground">Customer Orders</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Newly submitted QR orders for your shop. Full print execution and payment confirmation
          controls will be added in Phase 4.
        </p>
      </div>

      {isLoading ? (
        <Card>
          <CardContent className="flex items-center gap-3 py-10 text-sm text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
            Loading shop orders...
          </CardContent>
        </Card>
      ) : isError ? (
        <Card className="border-red-200">
          <CardContent className="flex items-center gap-3 py-8 text-sm text-red-700">
            <AlertCircle className="h-5 w-5 shrink-0" />
            <span>{error instanceof Error ? error.message : 'Unable to load orders.'}</span>
          </CardContent>
        </Card>
      ) : orders.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            <Printer className="mx-auto mb-2 h-6 w-6 text-muted-foreground" />
            No customer orders have been submitted yet.
          </CardContent>
        </Card>
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b bg-muted/40 text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Order #</th>
                  <th className="px-4 py-3">Submitted</th>
                  <th className="px-4 py-3">Files / Items</th>
                  <th className="px-4 py-3">Total (INR)</th>
                  <th className="px-4 py-3">Payment</th>
                  <th className="px-4 py-3">Order Status</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {orders.map((order) => (
                  <tr key={order.id} className="hover:bg-muted/20">
                    <td className="px-4 py-3 font-mono text-xs font-medium">
                      {order.order_number}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">
                      {new Date(order.created_at).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {order.file_count ?? 0} file(s), {order.item_count ?? 0} item(s)
                    </td>
                    <td className="px-4 py-3 font-semibold">
                      ₹{Number(order.total_amount).toFixed(2)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-col gap-1">
                        <span className="text-xs">{order.payment_method.replace(/_/g, ' ')}</span>
                        <Badge variant="outline" className="w-fit text-[10px]">
                          {order.payment_status}
                        </Badge>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant="warning">{order.order_status}</Badge>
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
