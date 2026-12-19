import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Loader2, Printer, RefreshCw } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

interface PrintQueueRow {
  id: string;
  order_id: string;
  job_status: string;
  printer_name: string | null;
  spooler_job_id: string | null;
  error_message: string | null;
  created_at: string;
  orders: { order_number: string };
  order_items: {
    original_filename: string;
    copies: number;
    paper_size: string;
    print_mode: string;
    sidedness: string;
  };
}

export function OwnerPrintQueuePage() {
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ['owner-print-jobs'],
    queryFn: () => apiRequest<{ jobs: PrintQueueRow[] }>('/owner/print-jobs'),
    refetchInterval: 10000,
  });

  const reprintMutation = useMutation({
    mutationFn: (jobId: string) =>
      apiRequest(`/owner/print-jobs/${jobId}/reprint`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Owner initiated manual reprint' }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['owner-print-jobs'] });
    },
  });

  const jobs = data?.jobs ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-foreground">Print Queue</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Monitor print jobs dispatched to your Windows Desktop Print Agent.
        </p>
      </div>

      {isLoading ? (
        <Card>
          <CardContent className="flex items-center gap-3 py-10 text-sm text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
            Loading print queue...
          </CardContent>
        </Card>
      ) : jobs.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            <Printer className="mx-auto mb-2 h-6 w-6 text-muted-foreground" />
            No print jobs queued yet. Open an eligible order and click &ldquo;Dispatch to Print
            Agent&rdquo;.
          </CardContent>
        </Card>
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b bg-muted/40 text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Order #</th>
                  <th className="px-4 py-3">Document</th>
                  <th className="px-4 py-3">Settings</th>
                  <th className="px-4 py-3">Printer / Spooler</th>
                  <th className="px-4 py-3">Job Status</th>
                  <th className="px-4 py-3 text-right">Order</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {jobs.map((job) => (
                  <tr key={job.id}>
                    <td className="px-4 py-3 font-mono text-xs">{job.orders.order_number}</td>
                    <td className="px-4 py-3 text-xs font-medium">
                      {job.order_items.original_filename}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">
                      {job.order_items.paper_size} &middot; {job.order_items.print_mode} &middot;{' '}
                      {job.order_items.copies}x
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {job.printer_name ?? 'Default'}{' '}
                      {job.spooler_job_id ? `(${job.spooler_job_id})` : ''}
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        variant={
                          job.job_status === 'SUBMITTED_TO_SPOOLER' ||
                          job.job_status === 'COMPLETED'
                            ? 'success'
                            : job.job_status === 'FAILED'
                              ? 'destructive'
                              : 'warning'
                        }
                      >
                        {job.job_status}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex justify-end gap-2">
                        {(job.job_status === 'FAILED' ||
                          job.job_status === 'SUBMITTED_TO_SPOOLER') && (
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={reprintMutation.isPending}
                            onClick={() => reprintMutation.mutate(job.id)}
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                            Reprint
                          </Button>
                        )}
                        <Link to={`/owner/orders/${job.order_id}`}>
                          <Button size="sm" variant="outline">
                            Open
                          </Button>
                        </Link>
                      </div>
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
