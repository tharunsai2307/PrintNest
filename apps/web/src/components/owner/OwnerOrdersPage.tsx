import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { OrderSummary } from '@quickxerox/shared';
import { AlertCircle, Loader2, Printer, Search } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { useRealtimeNotifications } from '@/hooks/useRealtimeNotifications';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';

export function OwnerOrdersPage() {
  useRealtimeNotifications(true);

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('ALL');
  const [paymentStatus, setPaymentStatus] = useState('ALL');
  const [date, setDate] = useState('');

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['owner-orders', page, search, status, paymentStatus, date],
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), limit: '20' });
      if (search.trim()) params.set('search', search.trim());
      if (status !== 'ALL') params.set('status', status);
      if (paymentStatus !== 'ALL') params.set('payment_status', paymentStatus);
      if (date) params.set('date', date);
      return apiRequest<{
        orders: OrderSummary[];
        pagination: { page: number; limit: number; total: number };
      }>(`/owner/orders?${params.toString()}`);
    },
  });

  const orders = data?.orders ?? [];
  const total = data?.pagination.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / 20));

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-foreground">Customer Orders</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Manage incoming QR orders, confirm payments, and dispatch print jobs.
        </p>
      </div>

      {/* Filters */}
      <div className="grid gap-3 sm:grid-cols-4">
        <div className="relative">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            className="pl-9"
            placeholder="Order # (e.g. QX-...)"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </div>
        <select
          className="h-10 rounded-md border bg-card px-3 text-sm"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
        >
          <option value="ALL">All Order Statuses</option>
          <option value="CREATED">Created</option>
          <option value="AWAITING_PAYMENT">Awaiting Payment</option>
          <option value="CONFIRMED">Confirmed</option>
          <option value="PRINTING">Printing</option>
          <option value="SUBMITTED_TO_PRINTER">Submitted to Printer</option>
          <option value="READY_FOR_PICKUP">Ready for Pickup</option>
          <option value="COMPLETED">Completed</option>
          <option value="CANCELLED">Cancelled</option>
        </select>
        <select
          className="h-10 rounded-md border bg-card px-3 text-sm"
          value={paymentStatus}
          onChange={(e) => {
            setPaymentStatus(e.target.value);
            setPage(1);
          }}
        >
          <option value="ALL">All Payment Statuses</option>
          <option value="PAY_AT_SHOP">Pay at Shop</option>
          <option value="PENDING">Pending</option>
          <option value="PAID">Paid</option>
          <option value="FAILED">Failed</option>
        </select>
        <Input
          type="date"
          value={date}
          onChange={(e) => {
            setDate(e.target.value);
            setPage(1);
          }}
        />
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
            No matching customer orders found.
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
                  <th className="px-4 py-3 text-right">Action</th>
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
                        <Badge
                          variant={order.payment_status === 'PAID' ? 'success' : 'outline'}
                          className="w-fit text-[10px]"
                        >
                          {order.payment_status}
                        </Badge>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        variant={
                          order.order_status === 'COMPLETED'
                            ? 'success'
                            : order.order_status === 'CANCELLED'
                              ? 'destructive'
                              : 'warning'
                        }
                      >
                        {order.order_status}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link to={`/owner/orders/${order.id}`}>
                        <Button size="sm" variant="outline">
                          Manage
                        </Button>
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between border-t px-4 py-3 text-xs text-muted-foreground">
            <span>
              Page {page} of {totalPages} ({total} total)
            </span>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
              >
                Previous
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}
