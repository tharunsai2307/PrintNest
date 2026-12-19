import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import type {
  ShopApplicationDetail,
  ShopPaymentProfileRestricted,
} from '@quickxerox/shared';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Eye,
  ExternalLink,
  FileText,
  Loader2,
  MessageSquareWarning,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export function AdminApplicationReview() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [remarks, setRemarks] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [restrictedPayment, setRestrictedPayment] =
    useState<ShopPaymentProfileRestricted | null>(null);

  const detailQuery = useQuery({
    queryKey: ['admin-application-detail', id],
    queryFn: () => apiRequest<ShopApplicationDetail>(`/admin/applications/${id}`),
    enabled: Boolean(id),
  });

  const revealBankMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ paymentProfile: ShopPaymentProfileRestricted | null }>(
        `/admin/applications/${id}/payment`
      ),
    onSuccess: (res) => {
      setRestrictedPayment(res.paymentProfile);
    },
    onError: (err) => {
      setActionError(err instanceof Error ? err.message : 'Unable to reveal bank details.');
    },
  });

  const decisionMutation = useMutation({
    mutationFn: (action: 'approve' | 'request-changes' | 'reject') =>
      apiRequest<ShopApplicationDetail>(`/admin/applications/${id}/${action}`, {
        method: 'POST',
        body: JSON.stringify({ remarks: remarks.trim() || undefined }),
      }),
    onSuccess: () => {
      setRemarks('');
      setActionError(null);
      void queryClient.invalidateQueries({ queryKey: ['admin-application-detail', id] });
      void queryClient.invalidateQueries({ queryKey: ['admin-applications'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-audit-logs'] });
    },
    onError: (err) => {
      setActionError(err instanceof Error ? err.message : 'Action failed.');
    },
  });

  if (detailQuery.isLoading) {
    return (
      <Card>
        <CardContent className="flex items-center gap-3 py-10 text-sm text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin text-primary" />
          Loading application details...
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
            {detailQuery.error instanceof Error
              ? detailQuery.error.message
              : 'Unable to load application.'}
          </span>
        </CardContent>
      </Card>
    );
  }

  const detail = detailQuery.data;
  const canDecide =
    detail.application.application_status === 'PENDING_REVIEW' ||
    (detail.application.application_status as string) === 'PENDING';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="outline" size="sm" onClick={() => navigate('/admin/applications')}>
          <ArrowLeft className="h-4 w-4" />
          Back to Applications
        </Button>
        <Badge
          variant={
            detail.application.application_status === 'APPROVED'
              ? 'success'
              : detail.application.application_status === 'REJECTED'
                ? 'destructive'
                : 'warning'
          }
        >
          {detail.application.application_status}
        </Badge>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* 1. Owner Information */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">1. Owner Information</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1.5 text-sm">
            <p>
              <span className="text-muted-foreground">Name:</span>{' '}
              <strong>{detail.owner.full_name}</strong>
            </p>
            <p>
              <span className="text-muted-foreground">Email:</span> {detail.owner.email}
            </p>
            <p>
              <span className="text-muted-foreground">Mobile:</span>{' '}
              {detail.owner.phone ?? 'Not provided'}
            </p>
            <p>
              <span className="text-muted-foreground">Account Status:</span>{' '}
              {detail.owner.account_status}
            </p>
          </CardContent>
        </Card>

        {/* 2 & 3. Shop & Location */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">2. Shop &amp; Location</CardTitle>
            <CardDescription>
              Reference: {detail.application.reference_number} &middot; Shop Status:{' '}
              {detail.shop.shop_status}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-1.5 text-sm">
            <p className="font-medium text-foreground">{detail.shop.shop_name}</p>
            {detail.shop.description ? (
              <p className="text-muted-foreground">{detail.shop.description}</p>
            ) : null}
            <p>
              {detail.shop.address}, {detail.shop.city}, {detail.shop.state} - {detail.shop.pincode}
            </p>
            <p className="text-xs text-muted-foreground">
              Coordinates: {detail.shop.latitude ?? 'N/A'}, {detail.shop.longitude ?? 'N/A'}
            </p>
            <p className="text-xs text-muted-foreground">
              Contact: {detail.shop.contact_number} {detail.shop.email ? `| ${detail.shop.email}` : ''}
            </p>
          </CardContent>
        </Card>

        {/* 4. Opening Hours */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">3. Opening Hours</CardTitle>
          </CardHeader>
          <CardContent className="divide-y text-xs">
            {Object.entries(detail.shop.opening_hours ?? {}).map(([day, dh]) => (
              <div key={day} className="flex justify-between py-1.5">
                <span className="font-medium capitalize">{day}</span>
                <span className="text-muted-foreground">
                  {dh?.closed ? 'Closed' : `${dh?.open ?? '--'} - ${dh?.close ?? '--'}`}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>

        {/* 5. Initial Pricing */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">4. Initial Pricing (INR)</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {detail.pricing.length === 0 ? (
              <p className="text-muted-foreground">No pricing configured.</p>
            ) : (
              detail.pricing.map((p) => (
                <div key={p.id} className="flex justify-between border-b pb-1.5">
                  <span>
                    {p.service_type} &middot; {p.paper_size} &middot; {p.print_mode} &middot;{' '}
                    {p.sidedness}
                  </span>
                  <span className="font-semibold">
                    INR {Number(p.price_per_page).toFixed(2)} ({p.pricing_unit})
                  </span>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        {/* 6 & 7. UPI & Restricted Bank Info */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">5. Payment Information (Restricted)</CardTitle>
            <CardDescription>
              Full bank account numbers are encrypted at rest and audit-logged on access.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {!detail.paymentProfile ? (
              <p className="text-muted-foreground">No payment profile submitted.</p>
            ) : (
              <>
                <p>
                  <span className="text-muted-foreground">UPI ID:</span>{' '}
                  {detail.paymentProfile.upi_id}
                </p>
                <p>
                  <span className="text-muted-foreground">Payee:</span>{' '}
                  {detail.paymentProfile.payee_name}
                </p>
                <p>
                  <span className="text-muted-foreground">Account Holder:</span>{' '}
                  {detail.paymentProfile.account_holder_name}
                </p>
                <p>
                  <span className="text-muted-foreground">Bank / IFSC:</span>{' '}
                  {detail.paymentProfile.bank_name} ({detail.paymentProfile.ifsc_code})
                </p>
                <p>
                  <span className="text-muted-foreground">Account Number:</span>{' '}
                  {restrictedPayment ? (
                    <strong className="font-mono">{restrictedPayment.account_number}</strong>
                  ) : (
                    <span>••••{detail.paymentProfile.account_number_last4}</span>
                  )}
                </p>
                {!restrictedPayment ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => revealBankMutation.mutate()}
                    disabled={revealBankMutation.isPending}
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Reveal Full Account Number (Audit Logged)
                  </Button>
                ) : null}
              </>
            )}
          </CardContent>
        </Card>

        {/* 8. Verification Documents */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">6. Verification Documents</CardTitle>
            <CardDescription>Short-lived private signed URLs (300s).</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {detail.documents.length === 0 ? (
              <p className="text-muted-foreground">No documents uploaded.</p>
            ) : (
              detail.documents.map((doc) => (
                <div
                  key={doc.id}
                  className="flex items-center justify-between rounded border px-3 py-2"
                >
                  <div className="flex items-center gap-2">
                    <FileText className="h-4 w-4 text-primary" />
                    <div>
                      <p className="text-xs font-medium">{doc.file_name}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {doc.document_type.replace(/_/g, ' ')}
                      </p>
                    </div>
                  </div>
                  {doc.signed_url ? (
                    <a
                      href={doc.signed_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                    >
                      Inspect
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : null}
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Admin Decision Panel */}
      {canDecide ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Administrator Decision</CardTitle>
            <CardDescription>
              Approving sets shop status to APPROVED (awaiting activation). Requesting changes or
              rejecting requires remarks. Every action is recorded in admin_audit_logs.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {actionError ? (
              <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                {actionError}
              </div>
            ) : null}

            <div className="space-y-1.5">
              <Label htmlFor="admin_remarks">
                Remarks (required for Request Changes / Reject)
              </Label>
              <Input
                id="admin_remarks"
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="Enter verification notes, missing document details, or rejection reason"
              />
            </div>

            <div className="flex flex-wrap gap-3">
              <Button
                type="button"
                disabled={decisionMutation.isPending}
                onClick={() => decisionMutation.mutate('approve')}
              >
                <CheckCircle2 className="h-4 w-4" />
                Approve Application
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={decisionMutation.isPending}
                onClick={() => decisionMutation.mutate('request-changes')}
              >
                <MessageSquareWarning className="h-4 w-4" />
                Request Changes
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={decisionMutation.isPending}
                onClick={() => decisionMutation.mutate('reject')}
              >
                <XCircle className="h-4 w-4" />
                Reject Application
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {/* 9. Review History */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Clock className="h-4 w-4 text-primary" />
            7. Application Review History
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {detail.history.length === 0 ? (
            <p className="text-muted-foreground">No history recorded yet.</p>
          ) : (
            detail.history.map((item) => (
              <div key={item.id} className="flex justify-between border-l-2 border-primary/40 pl-3">
                <div>
                  <p className="font-medium">
                    {item.action} &rarr; {item.to_status}
                  </p>
                  {item.remarks ? (
                    <p className="text-xs text-muted-foreground">{item.remarks}</p>
                  ) : null}
                </div>
                <span className="text-xs text-muted-foreground">
                  {new Date(item.created_at).toLocaleString()}
                </span>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
