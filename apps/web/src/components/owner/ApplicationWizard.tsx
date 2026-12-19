import React, { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  DAYS_OF_WEEK,
  DOCUMENT_TYPES,
  PAPER_SIZES,
  PRICING_UNITS,
  PRINT_MODES,
  SERVICE_TYPES,
  SIDEDNESS_OPTIONS,
  type DayOfWeek,
  type DocumentType,
  type OpeningHours,
  type PricingEntryInput,
  type ShopApplicationDetail,
} from '@quickxerox/shared';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  Loader2,
  Plus,
  Save,
  Send,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiRequest, apiUpload } from '@/lib/api';
import { LocationPicker } from './LocationPicker';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';

const DEFAULT_PRICING_PRESETS: PricingEntryInput[] = [
  {
    service_type: 'PRINTING',
    paper_size: 'A4',
    print_mode: 'BLACK_AND_WHITE',
    sidedness: 'SINGLE_SIDED',
    price_per_page: 2,
    pricing_unit: 'PER_PAGE',
    is_active: true,
  },
  {
    service_type: 'PRINTING',
    paper_size: 'A4',
    print_mode: 'BLACK_AND_WHITE',
    sidedness: 'DOUBLE_SIDED',
    price_per_page: 3,
    pricing_unit: 'PER_SHEET',
    is_active: true,
  },
  {
    service_type: 'PRINTING',
    paper_size: 'A4',
    print_mode: 'COLOR',
    sidedness: 'SINGLE_SIDED',
    price_per_page: 10,
    pricing_unit: 'PER_PAGE',
    is_active: true,
  },
  {
    service_type: 'PRINTING',
    paper_size: 'A3',
    print_mode: 'BLACK_AND_WHITE',
    sidedness: 'SINGLE_SIDED',
    price_per_page: 5,
    pricing_unit: 'PER_PAGE',
    is_active: true,
  },
  {
    service_type: 'PHOTOCOPY',
    paper_size: 'A4',
    print_mode: 'BLACK_AND_WHITE',
    sidedness: 'SINGLE_SIDED',
    price_per_page: 1.5,
    pricing_unit: 'PER_PAGE',
    is_active: true,
  },
];

const STEP_LABELS = [
  '1. Shop & Location',
  '2. Initial Pricing',
  '3. Payment Info',
  '4. Verification Docs',
  '5. Review & Submit',
];

export function ApplicationWizard({ detail }: { detail: ShopApplicationDetail }) {
  const queryClient = useQueryClient();
  const [step, setStep] = useState(0);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );
  const [confirmSubmit, setConfirmSubmit] = useState(false);

  const isEditable =
    detail.application.application_status === 'DRAFT' ||
    detail.application.application_status === 'CHANGES_REQUESTED';

  // Step 1: Shop Info
  const [shopName, setShopName] = useState(
    detail.shop.shop_name === 'Untitled Shop' ? '' : detail.shop.shop_name
  );
  const [description, setDescription] = useState(detail.shop.description ?? '');
  const [contactNumber, setContactNumber] = useState(detail.shop.contact_number);
  const [shopEmail, setShopEmail] = useState(detail.shop.email ?? '');
  const [address, setAddress] = useState(detail.shop.address);
  const [city, setCity] = useState(detail.shop.city);
  const [stateName, setStateName] = useState(detail.shop.state);
  const [pincode, setPincode] = useState(detail.shop.pincode);
  const [latitude, setLatitude] = useState<number | null>(detail.shop.latitude);
  const [longitude, setLongitude] = useState<number | null>(detail.shop.longitude);
  const [openingHours, setOpeningHours] = useState<OpeningHours>(
    detail.shop.opening_hours ?? {}
  );

  // Step 2: Pricing
  const [pricingRows, setPricingRows] = useState<PricingEntryInput[]>(
    detail.pricing.length > 0
      ? detail.pricing.map((p) => ({
          service_type: p.service_type,
          paper_size: p.paper_size,
          print_mode: p.print_mode,
          sidedness: p.sidedness,
          price_per_page: Number(p.price_per_page),
          pricing_unit: p.pricing_unit,
          custom_label: p.custom_label,
          is_active: p.is_active,
        }))
      : DEFAULT_PRICING_PRESETS
  );

  // Step 3: Payment Info
  const [upiId, setUpiId] = useState(detail.paymentProfile?.upi_id ?? '');
  const [payeeName, setPayeeName] = useState(detail.paymentProfile?.payee_name ?? '');
  const [accountHolder, setAccountHolder] = useState(
    detail.paymentProfile?.account_holder_name ?? ''
  );
  const [bankName, setBankName] = useState(detail.paymentProfile?.bank_name ?? '');
  const [accountNumber, setAccountNumber] = useState('');
  const [ifscCode, setIfscCode] = useState(detail.paymentProfile?.ifsc_code ?? '');

  // Step 4: Upload state
  const [docType, setDocType] = useState<DocumentType>('BUSINESS_LICENSE');
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    setShopName(detail.shop.shop_name === 'Untitled Shop' ? '' : detail.shop.shop_name);
    setDescription(detail.shop.description ?? '');
    setContactNumber(detail.shop.contact_number);
    setShopEmail(detail.shop.email ?? '');
    setAddress(detail.shop.address);
    setCity(detail.shop.city);
    setStateName(detail.shop.state);
    setPincode(detail.shop.pincode);
    setLatitude(detail.shop.latitude);
    setLongitude(detail.shop.longitude);
    setOpeningHours(detail.shop.opening_hours ?? {});
  }, [detail.shop]);

  const saveMutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      apiRequest<ShopApplicationDetail>(`/owner/applications/${detail.application.id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      setFeedback({ type: 'success', message: 'Draft saved successfully.' });
      void queryClient.invalidateQueries({ queryKey: ['owner-application-detail'] });
      void queryClient.invalidateQueries({ queryKey: ['owner-applications'] });
    },
    onError: (err) => {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to save draft.',
      });
    },
  });

  const submitMutation = useMutation({
    mutationFn: () => {
      const endpoint =
        detail.application.application_status === 'CHANGES_REQUESTED'
          ? `/owner/applications/${detail.application.id}/resubmit`
          : `/owner/applications/${detail.application.id}/submit`;
      return apiRequest<ShopApplicationDetail>(endpoint, { method: 'POST' });
    },
    onSuccess: () => {
      setConfirmSubmit(false);
      setFeedback({
        type: 'success',
        message: 'Application submitted for administrator review.',
      });
      void queryClient.invalidateQueries({ queryKey: ['owner-application-detail'] });
      void queryClient.invalidateQueries({ queryKey: ['owner-applications'] });
    },
    onError: (err) => {
      setConfirmSubmit(false);
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Submission failed.',
      });
    },
  });

  function handleSaveCurrentStep() {
    setFeedback(null);
    if (step === 0) {
      saveMutation.mutate({
        shop: {
          shop_name: shopName,
          description,
          contact_number: contactNumber,
          email: shopEmail,
          address,
          city,
          state: stateName,
          pincode,
          latitude,
          longitude,
          opening_hours: openingHours,
        },
      });
    } else if (step === 1) {
      saveMutation.mutate({ pricing: pricingRows });
    } else if (step === 2) {
      const paymentPayload: Record<string, unknown> = {
        upi_id: upiId,
        payee_name: payeeName,
        account_holder_name: accountHolder,
        bank_name: bankName,
        ifsc_code: ifscCode.toUpperCase(),
      };
      if (accountNumber.trim()) {
        paymentPayload.account_number = accountNumber.trim();
      }
      saveMutation.mutate({ payment: paymentPayload });
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setFeedback(null);
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('document_type', docType);
      formData.append('file', file);
      await apiUpload(`/owner/applications/${detail.application.id}/documents`, formData);
      setFeedback({ type: 'success', message: `Uploaded "${file.name}" securely.` });
      await queryClient.invalidateQueries({ queryKey: ['owner-application-detail'] });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Document upload failed.',
      });
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  }

  async function handleDeleteDoc(docId: string) {
    setFeedback(null);
    try {
      await apiRequest(`/owner/applications/${detail.application.id}/documents/${docId}`, {
        method: 'DELETE',
      });
      await queryClient.invalidateQueries({ queryKey: ['owner-application-detail'] });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to delete document.',
      });
    }
  }

  function updateDayHours(day: DayOfWeek, patch: Partial<{ open: string; close: string; closed: boolean }>) {
    setOpeningHours((prev) => ({
      ...prev,
      [day]: {
        open: prev[day]?.open ?? '09:00',
        close: prev[day]?.close ?? '21:00',
        closed: prev[day]?.closed ?? false,
        ...patch,
      },
    }));
  }

  return (
    <div className="space-y-6">
      {/* Status & Completion Header */}
      <Card>
        <CardHeader className="pb-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2.5">
                <CardTitle>Application {detail.application.reference_number}</CardTitle>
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
              <CardDescription className="mt-1">
                {detail.application.submitted_at
                  ? `Submitted on ${new Date(detail.application.submitted_at).toLocaleDateString()}`
                  : 'Draft in progress — save anytime and submit when complete.'}
              </CardDescription>
            </div>
            <div className="text-right">
              <p className="text-xs font-medium text-muted-foreground">Completion</p>
              <p className="text-lg font-semibold text-foreground">
                {detail.completion.percentage}%
              </p>
            </div>
          </div>

          <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-secondary">
            <div
              className="h-full bg-primary transition-all"
              style={{ width: `${detail.completion.percentage}%` }}
            />
          </div>
        </CardHeader>

        {detail.application.admin_remarks ? (
          <CardContent className="pt-0">
            <div
              className={`rounded-md border p-3 text-sm ${
                detail.application.application_status === 'REJECTED'
                  ? 'border-red-200 bg-red-50 text-red-800'
                  : 'border-amber-200 bg-amber-50 text-amber-900'
              }`}
            >
              <p className="font-medium">Administrator Remarks:</p>
              <p className="mt-1">{detail.application.admin_remarks}</p>
            </div>
          </CardContent>
        ) : null}

        {detail.application.application_status === 'APPROVED' ? (
          <CardContent className="pt-0">
            <div className="flex items-start gap-3 rounded-md border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
              <div>
                <p className="font-semibold">Application Approved — Awaiting Activation</p>
                <p className="mt-1">
                  Your shop status is <strong>{detail.shop.shop_status}</strong>. Operational
                  activation and customer QR ordering will be enabled in the next phase; your shop
                  is not yet accepting orders.
                </p>
              </div>
            </div>
          </CardContent>
        ) : null}
      </Card>

      {feedback ? (
        <div
          role="alert"
          className={`flex items-start gap-2.5 rounded-md border p-3 text-sm ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-red-200 bg-red-50 text-red-700'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          ) : (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <span>{feedback.message}</span>
        </div>
      ) : null}

      {/* Stepper Tabs */}
      {isEditable ? (
        <div className="flex flex-wrap gap-2">
          {STEP_LABELS.map((label, idx) => (
            <button
              key={label}
              type="button"
              onClick={() => setStep(idx)}
              className={`rounded-md border px-3 py-2 text-xs font-medium transition-colors sm:text-sm ${
                step === idx
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'bg-card text-muted-foreground hover:bg-accent hover:text-foreground'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      ) : null}

      {/* Step 1: Shop Info & Location */}
      {isEditable && step === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Shop Information &amp; Location</CardTitle>
            <CardDescription>
              Provide your shop details, address, map coordinates, and weekly operating hours.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="shop_name">Shop Name *</Label>
                <Input
                  id="shop_name"
                  value={shopName}
                  onChange={(e) => setShopName(e.target.value)}
                  placeholder="Sri Balaji Xerox & Prints"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="contact_number">Shop Contact Number *</Label>
                <Input
                  id="contact_number"
                  value={contactNumber}
                  onChange={(e) => setContactNumber(e.target.value)}
                  placeholder="9876543210"
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="description">Shop Description</Label>
                <Input
                  id="description"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="High-speed B&W/Color printing, spiral binding, and lamination"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="shop_email">Shop Email</Label>
                <Input
                  id="shop_email"
                  type="email"
                  value={shopEmail}
                  onChange={(e) => setShopEmail(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pincode">PIN Code *</Label>
                <Input
                  id="pincode"
                  value={pincode}
                  onChange={(e) => setPincode(e.target.value)}
                  placeholder="560001"
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="address">Full Street Address *</Label>
                <Input
                  id="address"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="No. 42, MG Road, Opposite City College"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="city">City *</Label>
                <Input id="city" value={city} onChange={(e) => setCity(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="state">State *</Label>
                <Input
                  id="state"
                  value={stateName}
                  onChange={(e) => setStateName(e.target.value)}
                />
              </div>
            </div>

            <LocationPicker
              latitude={latitude}
              longitude={longitude}
              addressQuery={`${address} ${city} ${stateName} ${pincode}`}
              onChange={(lat, lng) => {
                setLatitude(lat);
                setLongitude(lng);
              }}
            />

            <div className="space-y-3">
              <Label>Opening Hours &amp; Weekly Closing Days</Label>
              <div className="divide-y rounded-md border">
                {DAYS_OF_WEEK.map((day) => {
                  const dh = openingHours[day] ?? { open: '09:00', close: '21:00', closed: false };
                  return (
                    <div
                      key={day}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-sm"
                    >
                      <span className="w-28 font-medium capitalize">{day}</span>
                      <label className="flex items-center gap-2 text-xs text-muted-foreground">
                        <input
                          type="checkbox"
                          checked={dh.closed}
                          onChange={(e) => updateDayHours(day, { closed: e.target.checked })}
                        />
                        Closed
                      </label>
                      {!dh.closed ? (
                        <div className="flex items-center gap-2">
                          <Input
                            type="time"
                            className="h-8 w-32"
                            value={dh.open}
                            onChange={(e) => updateDayHours(day, { open: e.target.value })}
                          />
                          <span className="text-muted-foreground">to</span>
                          <Input
                            type="time"
                            className="h-8 w-32"
                            value={dh.close}
                            onChange={(e) => updateDayHours(day, { close: e.target.value })}
                          />
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">Weekly off</span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-between pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={handleSaveCurrentStep}
                disabled={saveMutation.isPending}
              >
                <Save className="h-4 w-4" />
                Save Draft
              </Button>
              <Button type="button" onClick={() => setStep(1)}>
                Next: Initial Pricing
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {/* Step 2: Initial Pricing */}
      {isEditable && step === 1 ? (
        <Card>
          <CardHeader>
            <CardTitle>Initial Shop Pricing (INR)</CardTitle>
            <CardDescription>
              Configure your shop-specific rates in INR. At least A4 B&amp;W Single-Sided printing
              is required.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-3">
              {pricingRows.map((row, idx) => (
                <div
                  key={`${row.service_type}-${row.paper_size}-${row.print_mode}-${row.sidedness}-${idx}`}
                  className="grid gap-2 rounded-md border bg-background/50 p-3 sm:grid-cols-6 sm:items-end"
                >
                  <div>
                    <Label className="text-xs">Service</Label>
                    <select
                      className="mt-1 h-9 w-full rounded-md border bg-card px-2 text-xs"
                      value={row.service_type}
                      onChange={(e) => {
                        const next = [...pricingRows];
                        next[idx] = {
                          ...row,
                          service_type: e.target.value as PricingEntryInput['service_type'],
                        };
                        setPricingRows(next);
                      }}
                    >
                      {SERVICE_TYPES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <Label className="text-xs">Paper</Label>
                    <select
                      className="mt-1 h-9 w-full rounded-md border bg-card px-2 text-xs"
                      value={row.paper_size}
                      onChange={(e) => {
                        const next = [...pricingRows];
                        next[idx] = {
                          ...row,
                          paper_size: e.target.value as PricingEntryInput['paper_size'],
                        };
                        setPricingRows(next);
                      }}
                    >
                      {PAPER_SIZES.map((ps) => (
                        <option key={ps} value={ps}>
                          {ps}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <Label className="text-xs">Mode</Label>
                    <select
                      className="mt-1 h-9 w-full rounded-md border bg-card px-2 text-xs"
                      value={row.print_mode}
                      onChange={(e) => {
                        const next = [...pricingRows];
                        next[idx] = {
                          ...row,
                          print_mode: e.target.value as PricingEntryInput['print_mode'],
                        };
                        setPricingRows(next);
                      }}
                    >
                      {PRINT_MODES.map((pm) => (
                        <option key={pm} value={pm}>
                          {pm === 'BLACK_AND_WHITE' ? 'B&W' : 'COLOR'}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <Label className="text-xs">Sidedness</Label>
                    <select
                      className="mt-1 h-9 w-full rounded-md border bg-card px-2 text-xs"
                      value={row.sidedness}
                      onChange={(e) => {
                        const next = [...pricingRows];
                        next[idx] = {
                          ...row,
                          sidedness: e.target.value as PricingEntryInput['sidedness'],
                        };
                        setPricingRows(next);
                      }}
                    >
                      {SIDEDNESS_OPTIONS.map((sd) => (
                        <option key={sd} value={sd}>
                          {sd === 'SINGLE_SIDED' ? 'Single' : 'Double'}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <Label className="text-xs">Price (INR) &amp; Unit</Label>
                    <div className="mt-1 flex gap-1">
                      <Input
                        type="number"
                        min="0"
                        step="0.5"
                        className="h-9"
                        value={row.price_per_page}
                        onChange={(e) => {
                          const next = [...pricingRows];
                          next[idx] = { ...row, price_per_page: Number(e.target.value) };
                          setPricingRows(next);
                        }}
                      />
                      <select
                        className="h-9 rounded-md border bg-card px-1.5 text-[11px]"
                        value={row.pricing_unit}
                        onChange={(e) => {
                          const next = [...pricingRows];
                          next[idx] = {
                            ...row,
                            pricing_unit: e.target.value as PricingEntryInput['pricing_unit'],
                          };
                          setPricingRows(next);
                        }}
                      >
                        {PRICING_UNITS.map((u) => (
                          <option key={u} value={u}>
                            {u.replace('PER_', '/')}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => setPricingRows(pricingRows.filter((_, i) => i !== idx))}
                      aria-label="Remove pricing row"
                    >
                      <Trash2 className="h-4 w-4 text-muted-foreground" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                setPricingRows([
                  ...pricingRows,
                  {
                    service_type: 'LAMINATION',
                    paper_size: 'A4',
                    print_mode: 'COLOR',
                    sidedness: 'SINGLE_SIDED',
                    price_per_page: 20,
                    pricing_unit: 'PER_DOCUMENT',
                    is_active: true,
                  },
                ])
              }
            >
              <Plus className="h-4 w-4" />
              Add Service Rate
            </Button>

            <div className="flex justify-between pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={handleSaveCurrentStep}
                disabled={saveMutation.isPending}
              >
                <Save className="h-4 w-4" />
                Save Pricing Draft
              </Button>
              <Button type="button" onClick={() => setStep(2)}>
                Next: Payment Info
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {/* Step 3: Payment Info */}
      {isEditable && step === 2 ? (
        <Card>
          <CardHeader>
            <CardTitle>Intended Payment Information</CardTitle>
            <CardDescription>
              Stored in a restricted payment profile with encrypted bank account numbers. Collecting
              this information does not enable live payment gateway settlements in Phase 2.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="upi_id">UPI ID *</Label>
                <Input
                  id="upi_id"
                  value={upiId}
                  onChange={(e) => setUpiId(e.target.value)}
                  placeholder="shopname@okicici"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="payee_name">UPI Payee Name *</Label>
                <Input
                  id="payee_name"
                  value={payeeName}
                  onChange={(e) => setPayeeName(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="account_holder">Bank Account Holder Name *</Label>
                <Input
                  id="account_holder"
                  value={accountHolder}
                  onChange={(e) => setAccountHolder(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="bank_name">Bank Name *</Label>
                <Input
                  id="bank_name"
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="account_number">
                  Bank Account Number{' '}
                  {detail.paymentProfile?.account_number_last4
                    ? `(Saved: ••••${detail.paymentProfile.account_number_last4})`
                    : '*'}
                </Label>
                <Input
                  id="account_number"
                  type="password"
                  value={accountNumber}
                  onChange={(e) => setAccountNumber(e.target.value)}
                  placeholder={
                    detail.paymentProfile
                      ? 'Leave blank to keep existing'
                      : 'Enter 9-18 digit account number'
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ifsc_code">IFSC Code *</Label>
                <Input
                  id="ifsc_code"
                  value={ifscCode}
                  onChange={(e) => setIfscCode(e.target.value.toUpperCase())}
                  placeholder="SBIN0001234"
                />
              </div>
            </div>

            <div className="flex justify-between pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={handleSaveCurrentStep}
                disabled={saveMutation.isPending}
              >
                <Save className="h-4 w-4" />
                Save Payment Draft
              </Button>
              <Button type="button" onClick={() => setStep(3)}>
                Next: Verification Docs
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {/* Step 4: Verification Documents */}
      {isEditable && step === 3 ? (
        <Card>
          <CardHeader>
            <CardTitle>Verification Documents (Private Storage)</CardTitle>
            <CardDescription>
              Upload Business License, Owner ID Proof, Shop Photo, or UPI QR Image (PDF, JPG, PNG,
              WEBP up to 10 MB). Stored privately with short-lived signed access.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="flex flex-wrap items-end gap-3 rounded-md border bg-background/50 p-4">
              <div className="min-w-[200px] flex-1 space-y-1.5">
                <Label htmlFor="doc_type">Document Type</Label>
                <select
                  id="doc_type"
                  className="h-10 w-full rounded-md border bg-card px-3 text-sm"
                  value={docType}
                  onChange={(e) => setDocType(e.target.value as DocumentType)}
                >
                  {DOCUMENT_TYPES.map((dt) => (
                    <option key={dt} value={dt}>
                      {dt.replace(/_/g, ' ')}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label
                  htmlFor="doc_upload"
                  className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
                >
                  {uploading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Uploading...
                    </>
                  ) : (
                    <>
                      <Upload className="h-4 w-4" />
                      Select &amp; Upload File
                    </>
                  )}
                </Label>
                <input
                  id="doc_upload"
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png,.webp"
                  className="sr-only"
                  disabled={uploading}
                  onChange={(e) => void handleFileUpload(e)}
                />
              </div>
            </div>

            {detail.documents.length === 0 ? (
              <p className="text-sm text-muted-foreground">No verification documents uploaded yet.</p>
            ) : (
              <div className="divide-y rounded-md border">
                {detail.documents.map((doc) => (
                  <div
                    key={doc.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm"
                  >
                    <div className="flex items-center gap-3">
                      <FileText className="h-4 w-4 text-primary" />
                      <div>
                        <p className="font-medium text-foreground">{doc.file_name}</p>
                        <p className="text-xs text-muted-foreground">
                          {doc.document_type.replace(/_/g, ' ')} &middot;{' '}
                          {Math.round(doc.file_size_bytes / 1024)} KB
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {doc.signed_url ? (
                        <a
                          href={doc.signed_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                        >
                          View
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      ) : null}
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => void handleDeleteDoc(doc.id)}
                        aria-label="Delete document"
                      >
                        <Trash2 className="h-4 w-4 text-muted-foreground" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="flex justify-end pt-2">
              <Button type="button" onClick={() => setStep(4)}>
                Next: Review &amp; Submit
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {/* Step 5 / Read-only Summary & Timeline */}
      {!isEditable || step === 4 ? (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Application Summary</CardTitle>
              <CardDescription>
                Review your shop profile, pricing, payment details, and verification documents.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              {!detail.completion.isReadyToSubmit && isEditable ? (
                <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-amber-900">
                  <p className="font-medium">Missing required items before submission:</p>
                  <ul className="mt-1 list-disc pl-5 text-xs">
                    {detail.completion.missingFields.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="rounded-md border p-3">
                  <p className="font-medium text-foreground">Shop Details</p>
                  <p className="mt-1 text-muted-foreground">{detail.shop.shop_name}</p>
                  <p className="text-muted-foreground">
                    {detail.shop.address}, {detail.shop.city}, {detail.shop.state} -{' '}
                    {detail.shop.pincode}
                  </p>
                </div>
                <div className="rounded-md border p-3">
                  <p className="font-medium text-foreground">Payment &amp; Pricing</p>
                  <p className="mt-1 text-muted-foreground">
                    Pricing rules configured: {detail.pricing.length}
                  </p>
                  <p className="text-muted-foreground">
                    {detail.paymentProfile
                      ? `UPI: ${detail.paymentProfile.upi_id} | Bank: ••••${detail.paymentProfile.account_number_last4}`
                      : 'Payment details not saved yet'}
                  </p>
                </div>
              </div>

              {isEditable ? (
                <div className="pt-2">
                  {!confirmSubmit ? (
                    <Button
                      type="button"
                      disabled={!detail.completion.isReadyToSubmit || submitMutation.isPending}
                      onClick={() => setConfirmSubmit(true)}
                    >
                      <Send className="h-4 w-4" />
                      {detail.application.application_status === 'CHANGES_REQUESTED'
                        ? 'Resubmit Application'
                        : 'Submit Application for Review'}
                    </Button>
                  ) : (
                    <div className="flex flex-wrap items-center gap-3 rounded-md border bg-secondary/50 p-3">
                      <span className="text-sm font-medium">
                        Confirm submission? You will not be able to edit while under review.
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        disabled={submitMutation.isPending}
                        onClick={() => submitMutation.mutate()}
                      >
                        {submitMutation.isPending ? 'Submitting...' : 'Confirm & Submit'}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setConfirmSubmit(false)}
                      >
                        Cancel
                      </Button>
                    </div>
                  )}
                </div>
              ) : null}
            </CardContent>
          </Card>

          {/* Review Timeline */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Clock className="h-4 w-4 text-primary" />
                Review History Timeline
              </CardTitle>
            </CardHeader>
            <CardContent>
              {detail.history.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No submission or review events recorded yet.
                </p>
              ) : (
                <div className="space-y-3">
                  {detail.history.map((item) => (
                    <div key={item.id} className="flex items-start justify-between border-l-2 border-primary/40 pl-3 text-sm">
                      <div>
                        <p className="font-medium text-foreground">
                          {item.action.replace(/_/g, ' ')} &rarr; {item.to_status}
                        </p>
                        {item.remarks ? (
                          <p className="mt-0.5 text-xs text-muted-foreground">{item.remarks}</p>
                        ) : null}
                      </div>
                      <span className="text-xs text-muted-foreground">
                        {new Date(item.created_at).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
