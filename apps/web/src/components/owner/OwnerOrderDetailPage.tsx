import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import type { OrderDetailResponse, OrderStatus } from '@quickxerox/shared';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  Eye,
  Loader2,
  Printer,
  Receipt,
  Send,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export function OwnerOrderDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [actionError, setActionError] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [showCancelBox, setShowCancelBox] = useState(false);

  // Pay-at-shop confirmation state
  const [offlineMethod, setOfflineMethod] = useState<'CASH' | 'UPI_OFFLINE' | 'CARD_OFFLINE'>('CASH');
  const [offlineRef, setOfflineRef] = useState('');

  // Browser print preview modal state
  const [previewDoc, setPreviewDoc] = useState<{
    signed_url: string;
    original_filename: string;
    mime_type: string;
  } | null>(null);

  const detailQuery = useQuery({
    queryKey: ['owner-order-detail', id],
    queryFn: () => apiRequest<OrderDetailResponse>(`/owner/orders/${id}`),
    enabled: Boolean(id),
  });

  const transitionMutation = useMutation({
    mutationFn: ({ to_status, remarks }: { to_status: OrderStatus; remarks?: string }) =>
      apiRequest(`/owner/orders/${id}/transition`, {
        method: 'POST',
        body: JSON.stringify({ to_status, remarks }),
      }),
    onSuccess: () => {
      setActionError(null);
      setShowCancelBox(false);
      setCancelReason('');
      void queryClient.invalidateQueries({ queryKey: ['owner-order-detail', id] });
      void queryClient.invalidateQueries({ queryKey: ['owner-orders'] });
      void queryClient.invalidateQueries({ queryKey: ['owner-overview'] });
    },
    onError: (err) => {
      setActionError(err instanceof Error ? err.message : 'Status transition failed.');
    },
  });

  const confirmPaymentMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/owner/orders/${id}/confirm-payment`, {
        method: 'POST',
        body: JSON.stringify({
          method: offlineMethod,
          reference_number: offlineRef.trim() || undefined,
        }),
      }),
    onSuccess: () => {
      setActionError(null);
      setOfflineRef('');
      void queryClient.invalidateQueries({ queryKey: ['owner-order-detail', id] });
      void queryClient.invalidateQueries({ queryKey: ['owner-orders'] });
      void queryClient.invalidateQueries({ queryKey: ['owner-payments'] });
      void queryClient.invalidateQueries({ queryKey: ['owner-overview'] });
    },
    onError: (err) => {
      setActionError(err instanceof Error ? err.message : 'Payment confirmation failed.');
    },
  });

  const dispatchAgentMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/owner/orders/${id}/print-jobs`, {
        method: 'POST',
        body: JSON.stringify({}),
      }),
    onSuccess: () => {
      setActionError(null);
      void queryClient.invalidateQueries({ queryKey: ['owner-order-detail', id] });
      void queryClient.invalidateQueries({ queryKey: ['owner-print-jobs'] });
    },
    onError: (err) => {
      setActionError(err instanceof Error ? err.message : 'Unable to dispatch print job.');
    },
  });

  async function openBrowserPreview(fileId: string) {
    setActionError(null);
    try {
      const res = await apiRequest<{
        signed_url: string;
        original_filename: string;
        mime_type: string;
      }>(`/owner/orders/${id}/files/${fileId}/preview`);
      setPreviewDoc(res);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to open document preview.');
    }
  }

  if (detailQuery.isLoading) {
    return (
      <Card>
        <CardContent className="flex items-center gap-3 py-10 text-sm text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin text-primary" />
          Loading order details...
        </CardContent>
      </Card>
    );
  }

  if (detailQuery.isError || !detailQuery.data) {
    return (
      <Card className="border-red-200">
        <CardContent className="flex items-center gap-3 py-8 text-sm text-red-700">
          <AlertCircle className="h-5 w-5 shrink-0" />
          <span>
            {detailQuery.error instanceof Error ? detailQuery.error.message : 'Order not found.'}
          </span>
        </CardContent>
      </Card>
    );
  }

  const { order, items, statusHistory, printJobs, receipt } = detailQuery.data;
  const canConfirmPayAtShop =
    order.payment_method === 'PAY_AT_SHOP' &&
    order.payment_status !== 'PAID' &&
    order.order_status !== 'CANCELLED';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="outline" size="sm" onClick={() => navigate('/owner/orders')}>
          <ArrowLeft className="h-4 w-4" />
          Back to Orders
        </Button>
        <div className="flex items-center gap-2">
          <Badge variant={order.payment_status === 'PAID' ? 'success' : 'outline'}>
            Payment: {order.payment_status}
          </Badge>
          <Badge variant="warning">Order: {order.order_status}</Badge>
        </div>
      </div>

      {actionError ? (
        <div className="flex items-center gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Order Summary & State Controls */}
        <Card>
          <CardHeader>
            <CardTitle className="font-mono text-lg">{order.order_number}</CardTitle>
            <CardDescription>
              Submitted {new Date(order.created_at).toLocaleString()} &middot; Total ₹
              {order.total_amount.toFixed(2)}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            {order.customer_note ? (
              <div className="rounded bg-secondary/60 p-2.5 text-xs">
                <strong>Customer Note:</strong> {order.customer_note}
              </div>
            ) : null}

            <div className="flex flex-wrap gap-2">
              {order.order_status === 'CREATED' || order.order_status === 'AWAITING_PAYMENT' ? (
                <Button
                  size="sm"
                  disabled={transitionMutation.isPending}
                  onClick={() => transitionMutation.mutate({ to_status: 'CONFIRMED' })}
                >
                  Confirm Order
                </Button>
              ) : null}
              {order.order_status === 'CONFIRMED' ? (
                <Button
                  size="sm"
                  disabled={transitionMutation.isPending}
                  onClick={() => transitionMutation.mutate({ to_status: 'PRINTING' })}
                >
                  Start Printing
                </Button>
              ) : null}
              {order.order_status === 'PRINTING' ||
              order.order_status === 'SUBMITTED_TO_PRINTER' ? (
                <Button
                  size="sm"
                  disabled={transitionMutation.isPending}
                  onClick={() =>
                    transitionMutation.mutate({
                      to_status: 'READY_FOR_PICKUP',
                      remarks: 'Owner confirmed physical print is ready for pickup',
                    })
                  }
                >
                  Mark Ready for Pickup
                </Button>
              ) : null}
              {order.order_status === 'READY_FOR_PICKUP' ? (
                <Button
                  size="sm"
                  disabled={transitionMutation.isPending}
                  onClick={() =>
                    transitionMutation.mutate({
                      to_status: 'COMPLETED',
                      remarks: 'Handed over to customer',
                    })
                  }
                >
                  Mark Completed
                </Button>
              ) : null}

              {order.order_status !== 'COMPLETED' && order.order_status !== 'CANCELLED' ? (
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={() => setShowCancelBox(true)}
                >
                  <XCircle className="h-4 w-4" />
                  Cancel Order
                </Button>
              ) : null}
            </div>

            {showCancelBox ? (
              <div className="space-y-2 rounded border p-3">
                <Label className="text-xs">Cancellation Reason *</Label>
                <Input
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="Enter reason for cancelling order"
                />
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="destructive"
                    disabled={transitionMutation.isPending}
                    onClick={() =>
                      transitionMutation.mutate({
                        to_status: 'CANCELLED',
                        remarks: cancelReason,
                      })
                    }
                  >
                    Confirm Cancel
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setShowCancelBox(false)}
                  >
                    Close
                  </Button>
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>

        {/* Payment Confirmation & Receipt */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <CreditCard className="h-4 w-4 text-primary" />
              Payment &amp; Receipt
            </CardTitle>
            <CardDescription>
              Method: {order.payment_method.replace(/_/g, ' ')} &middot; Due: ₹
              {order.total_amount.toFixed(2)}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            {canConfirmPayAtShop ? (
              <div className="space-y-3 rounded-md border bg-background/60 p-3">
                <p className="text-xs font-medium">Confirm Pay-at-Shop Payment Received</p>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    className="h-9 rounded-md border bg-card px-2 text-xs"
                    value={offlineMethod}
                    onChange={(e) =>
                      setOfflineMethod(e.target.value as 'CASH' | 'UPI_OFFLINE' | 'CARD_OFFLINE')
                    }
                  >
                    <option value="CASH">Cash</option>
                    <option value="UPI_OFFLINE">UPI (Counter)</option>
                    <option value="CARD_OFFLINE">Card</option>
                  </select>
                  <Input
                    className="h-9 text-xs"
                    placeholder="Ref # (optional)"
                    value={offlineRef}
                    onChange={(e) => setOfflineRef(e.target.value)}
                  />
                </div>
                <Button
                  size="sm"
                  disabled={confirmPaymentMutation.isPending}
                  onClick={() => confirmPaymentMutation.mutate()}
                >
                  <CheckCircle2 className="h-4 w-4" />
                  Confirm Payment Received (₹{order.total_amount.toFixed(2)})
                </Button>
              </div>
            ) : null}

            {receipt ? (
              <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                <p className="flex items-center gap-1.5 font-semibold">
                  <Receipt className="h-4 w-4" />
                  Receipt Issued: {receipt.receipt_number}
                </p>
                <p className="mt-1">
                  Paid ₹{Number(receipt.amount_paid).toFixed(2)} via {receipt.payment_method} (Ref:{' '}
                  {receipt.payment_reference})
                </p>
              </div>
            ) : order.payment_status !== 'PAID' ? (
              <p className="text-xs text-muted-foreground">
                Receipt will be issued only after payment is confirmed/verified.
              </p>
            ) : null}
          </CardContent>
        </Card>
      </div>

      {/* Print Items & Printing Controls */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle className="text-base">Documents &amp; Printing</CardTitle>
            <CardDescription>
              Use Browser Print Preview (manual status confirmation) or dispatch to your Windows
              Desktop Print Agent.
            </CardDescription>
          </div>
          <Button
            size="sm"
            variant="outline"
            disabled={dispatchAgentMutation.isPending}
            onClick={() => dispatchAgentMutation.mutate()}
          >
            <Send className="h-4 w-4" />
            Dispatch to Print Agent
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">
          {items.map((item) => (
            <div
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3 text-sm"
            >
              <div>
                <p className="font-medium text-foreground">{item.original_filename}</p>
                <p className="text-xs text-muted-foreground">
                  {item.paper_size} &middot; {item.print_mode} &middot; {item.sidedness} &middot;{' '}
                  {item.orientation} &middot; {item.copies} copy &middot; Pages:{' '}
                  {item.page_selection} ({item.selected_page_count}p)
                </p>
                <p className="mt-0.5 text-xs font-medium">Line Total: ₹{Number(item.line_total).toFixed(2)}</p>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  const fileMatch = detailQuery.data.files.find(
                    (f) => f.original_filename === item.original_filename
                  );
                  if (fileMatch) void openBrowserPreview(fileMatch.id);
                }}
              >
                <Eye className="h-4 w-4" />
                Browser Print Preview
              </Button>
            </div>
          ))}

          {printJobs.length > 0 ? (
            <div className="pt-2">
              <p className="mb-2 text-xs font-semibold uppercase text-muted-foreground">
                Print Agent Jobs
              </p>
              <div className="space-y-1.5 text-xs">
                {printJobs.map((j) => (
                  <div key={j.id} className="flex justify-between rounded bg-muted/40 px-3 py-2">
                    <span>
                      Job {j.id.slice(0, 8)} &middot; Printer: {j.printer_name ?? 'Auto'}
                    </span>
                    <Badge variant="outline">{j.job_status}</Badge>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* Browser Print Modal (never auto-completes order) */}
      {previewDoc ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <Card className="flex max-h-[90vh] w-full max-w-3xl flex-col">
            <CardHeader className="flex flex-row items-center justify-between border-b py-3">
              <div>
                <CardTitle className="text-base">{previewDoc.original_filename}</CardTitle>
                <CardDescription>
                  Opening browser print dialog does not mark the order printed—confirm status
                  manually after physical printing succeeds.
                </CardDescription>
              </div>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  onClick={() => {
                    const win = window.open(previewDoc.signed_url, '_blank');
                    win?.focus();
                  }}
                >
                  <Printer className="h-4 w-4" />
                  Open &amp; Print
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setPreviewDoc(null)}>
                  Close
                </Button>
              </div>
            </CardHeader>
            <CardContent className="flex-1 overflow-auto p-4">
              {previewDoc.mime_type === 'application/pdf' ? (
                <iframe
                  title={previewDoc.original_filename}
                  src={previewDoc.signed_url}
                  className="h-[65vh] w-full rounded border"
                />
              ) : (
                <img
                  src={previewDoc.signed_url}
                  alt={previewDoc.original_filename}
                  className="mx-auto max-h-[65vh] rounded border object-contain"
                />
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {/* Status History */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Order Status History</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-xs">
          {statusHistory.map((h) => (
            <div key={h.id} className="flex justify-between border-l-2 border-primary/40 pl-3 py-1">
              <div>
                <p className="font-medium text-foreground">
                  {h.to_status} ({h.actor_type})
                </p>
                {h.remarks ? <p className="text-muted-foreground">{h.remarks}</p> : null}
              </div>
              <span className="text-muted-foreground">
                {new Date(h.created_at).toLocaleString()}
              </span>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
