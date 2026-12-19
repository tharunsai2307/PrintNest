import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { PaymentRecord, ReceiptRecord } from '@quickxerox/shared';
import { CreditCard, Loader2, Printer, Receipt } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';

type PaymentListItem = PaymentRecord & {
  receipt?: { id: string; receipt_number: string } | null;
};

export function OwnerPaymentsPage() {
  const [method, setMethod] = useState('ALL');
  const [status, setStatus] = useState('ALL');
  const [date, setDate] = useState('');
  const [activeReceipt, setActiveReceipt] = useState<ReceiptRecord | null>(null);

  const paymentsQuery = useQuery({
    queryKey: ['owner-payments', method, status, date],
    queryFn: () => {
      const params = new URLSearchParams();
      if (method !== 'ALL') params.set('method', method);
      if (status !== 'ALL') params.set('status', status);
      if (date) params.set('date', date);
      const qs = params.toString();
      return apiRequest<{ payments: PaymentListItem[] }>(
        `/owner/payments${qs ? `?${qs}` : ''}`
      );
    },
  });

  async function openReceipt(receiptId: string) {
    const res = await apiRequest<{ receipt: ReceiptRecord }>(`/owner/receipts/${receiptId}`);
    setActiveReceipt(res.receipt);
  }

  const payments = paymentsQuery.data?.payments ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-foreground">
          Payments &amp; Receipts
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Immutable payment records and issued customer receipts.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <select
          className="h-10 rounded-md border bg-card px-3 text-sm"
          value={method}
          onChange={(e) => setMethod(e.target.value)}
        >
          <option value="ALL">All Payment Methods</option>
          <option value="CASH">Cash</option>
          <option value="UPI_OFFLINE">UPI (Counter)</option>
          <option value="CARD_OFFLINE">Card</option>
          <option value="ONLINE_PAYMENT">Online Payment</option>
        </select>
        <select
          className="h-10 rounded-md border bg-card px-3 text-sm"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="ALL">All Statuses</option>
          <option value="PAID">Paid</option>
          <option value="PENDING">Pending</option>
          <option value="FAILED">Failed</option>
        </select>
        <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </div>

      {paymentsQuery.isLoading ? (
        <Card>
          <CardContent className="flex items-center gap-3 py-10 text-sm text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
            Loading payment history...
          </CardContent>
        </Card>
      ) : payments.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            <CreditCard className="mx-auto mb-2 h-6 w-6 text-muted-foreground" />
            No payment records found.
          </CardContent>
        </Card>
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b bg-muted/40 text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Order #</th>
                  <th className="px-4 py-3">Method</th>
                  <th className="px-4 py-3">Amount</th>
                  <th className="px-4 py-3">Reference</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Receipt</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {payments.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-3 font-mono text-xs">{p.order_number}</td>
                    <td className="px-4 py-3 text-xs">{p.method}</td>
                    <td className="px-4 py-3 font-semibold">₹{Number(p.amount).toFixed(2)}</td>
                    <td className="px-4 py-3 font-mono text-xs text-muted-foreground">
                      {p.reference_number ?? '--'}
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={p.status === 'PAID' ? 'success' : 'warning'}>
                        {p.status}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {p.receipt ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void openReceipt(p.receipt!.id)}
                        >
                          <Receipt className="h-3.5 w-3.5" />
                          {p.receipt.receipt_number}
                        </Button>
                      ) : (
                        <span className="text-xs text-muted-foreground">--</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Printable Receipt Modal */}
      {activeReceipt ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <Card className="w-full max-w-md print:border-0 print:shadow-none">
            <CardHeader className="border-b text-center">
              <p className="text-xs font-semibold uppercase tracking-widest text-primary">
                QuickXerox Payment Receipt
              </p>
              <CardTitle className="text-lg">{activeReceipt.shop_name}</CardTitle>
              <p className="text-xs text-muted-foreground">
                {activeReceipt.shop_address}, {activeReceipt.shop_city}
              </p>
            </CardHeader>
            <CardContent className="space-y-2 pt-4 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Receipt #</span>
                <span className="font-mono font-semibold">{activeReceipt.receipt_number}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Order #</span>
                <span className="font-mono">{activeReceipt.order_number}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Payment Method</span>
                <span>{activeReceipt.payment_method}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Reference</span>
                <span className="font-mono text-xs">{activeReceipt.payment_reference}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Issued</span>
                <span>{new Date(activeReceipt.issued_at).toLocaleString()}</span>
              </div>
              <div className="flex justify-between border-t pt-2 text-base font-bold">
                <span>Amount Paid</span>
                <span>₹{Number(activeReceipt.amount_paid).toFixed(2)}</span>
              </div>
              <div className="flex justify-end gap-2 pt-4 print:hidden">
                <Button size="sm" variant="outline" onClick={() => window.print()}>
                  <Printer className="h-4 w-4" />
                  Print Receipt
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setActiveReceipt(null)}>
                  Close
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
