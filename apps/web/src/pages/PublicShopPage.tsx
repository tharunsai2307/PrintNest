import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ORIENTATIONS,
  parsePageRange,
  type CreatedOrderResponse,
  type OrderQuoteResult,
  type Orientation,
  type PaperSize,
  type PaymentMethod,
  type PrintMode,
  type PrintPreferenceItemInput,
  type PublicShopInfo,
  type PublicUploadedFile,
  type ServiceType,
  type Sidedness,
} from '@quickxerox/shared';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  FileText,
  Image as ImageIcon,
  Loader2,
  MapPin,
  Phone,
  Printer,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiRequest, apiUpload } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface LocalUploadItem {
  localId: string;
  file: File;
  previewUrl?: string;
  status: 'UPLOADING' | 'AVAILABLE' | 'UPLOAD_FAILED';
  error?: string;
  uploaded?: PublicUploadedFile;
  prefs: Omit<PrintPreferenceItemInput, 'order_file_id'>;
}

export function PublicShopPage() {
  const { publicSlug } = useParams<{ publicSlug: string }>();

  const shopQuery = useQuery({
    queryKey: ['public-shop', publicSlug],
    queryFn: () => apiRequest<PublicShopInfo>(`/public/shops/${publicSlug}`),
    enabled: Boolean(publicSlug),
  });

  const [uploads, setUploads] = useState<LocalUploadItem[]>([]);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('PAY_AT_SHOP');
  const [customerNote, setCustomerNote] = useState('');
  const [quote, setQuote] = useState<OrderQuoteResult | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [createdOrder, setCreatedOrder] = useState<CreatedOrderResponse | null>(null);
  const [idempotencyKey] = useState(() => crypto.randomUUID());

  const shop = shopQuery.data;

  const defaultService = useMemo(() => {
    return (
      shop?.services.find(
        (s) =>
          s.service_type === 'PRINTING' &&
          s.paper_size === 'A4' &&
          s.print_mode === 'BLACK_AND_WHITE' &&
          s.sidedness === 'SINGLE_SIDED'
      ) ?? shop?.services[0]
    );
  }, [shop]);

  async function uploadSingleFile(localItem: LocalUploadItem) {
    if (!publicSlug) return;
    setUploads((prev) =>
      prev.map((u) =>
        u.localId === localItem.localId ? { ...u, status: 'UPLOADING', error: undefined } : u
      )
    );
    try {
      const formData = new FormData();
      formData.append('file', localItem.file);
      const res = await apiUpload<{ file: PublicUploadedFile }>(
        `/public/shops/${publicSlug}/uploads`,
        formData
      );
      setUploads((prev) =>
        prev.map((u) =>
          u.localId === localItem.localId
            ? { ...u, status: 'AVAILABLE', uploaded: res.file, error: undefined }
            : u
        )
      );
    } catch (err) {
      setUploads((prev) =>
        prev.map((u) =>
          u.localId === localItem.localId
            ? {
                ...u,
                status: 'UPLOAD_FAILED',
                error: err instanceof Error ? err.message : 'Upload failed',
              }
            : u
        )
      );
    }
  }

  function handleFilesSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const selectedFiles = Array.from(e.target.files ?? []);
    if (selectedFiles.length === 0) return;

    const newItems: LocalUploadItem[] = selectedFiles.map((file) => ({
      localId: crypto.randomUUID(),
      file,
      previewUrl: file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined,
      status: 'UPLOADING',
      prefs: {
        service_type: (defaultService?.service_type ?? 'PRINTING') as ServiceType,
        paper_size: (defaultService?.paper_size ?? 'A4') as PaperSize,
        print_mode: (defaultService?.print_mode ?? 'BLACK_AND_WHITE') as PrintMode,
        sidedness: (defaultService?.sidedness ?? 'SINGLE_SIDED') as Sidedness,
        orientation: 'PORTRAIT' as Orientation,
        copies: 1,
        page_selection: 'ALL',
      },
    }));

    setUploads((prev) => [...prev, ...newItems]);
    for (const item of newItems) {
      void uploadSingleFile(item);
    }
    e.target.value = '';
  }

  function updatePrefs(
    localId: string,
    patch: Partial<Omit<PrintPreferenceItemInput, 'order_file_id'>>
  ) {
    setUploads((prev) =>
      prev.map((u) => (u.localId === localId ? { ...u, prefs: { ...u.prefs, ...patch } } : u))
    );
  }

  function removeUpload(localId: string) {
    setUploads((prev) => {
      const target = prev.find((u) => u.localId === localId);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((u) => u.localId !== localId);
    });
  }

  const readyItems = useMemo(
    () => uploads.filter((u) => u.status === 'AVAILABLE' && u.uploaded),
    [uploads]
  );

  // Recalculate server-side quote whenever ready items or preferences change
  useEffect(() => {
    if (!publicSlug || !shop?.is_available || readyItems.length === 0) {
      setQuote(null);
      setQuoteError(null);
      return;
    }

    // Validate page ranges client-side first for instant feedback
    for (const item of readyItems) {
      const check = parsePageRange(item.prefs.page_selection, item.uploaded!.page_count);
      if (!check.valid) {
        setQuote(null);
        setQuoteError(`${item.uploaded!.original_filename}: ${check.error}`);
        return;
      }
    }

    const timer = setTimeout(() => {
      setQuoting(true);
      setQuoteError(null);
      void apiRequest<OrderQuoteResult>('/public/orders/quote', {
        method: 'POST',
        body: JSON.stringify({
          shop_slug: publicSlug,
          items: readyItems.map((u) => ({
            order_file_id: u.uploaded!.id,
            ...u.prefs,
          })),
        }),
      })
        .then((res) => {
          setQuote(res);
          setQuoteError(null);
        })
        .catch((err) => {
          setQuote(null);
          setQuoteError(err instanceof Error ? err.message : 'Unable to calculate price.');
        })
        .finally(() => setQuoting(false));
    }, 250);

    return () => clearTimeout(timer);
  }, [publicSlug, shop?.is_available, readyItems]);

  async function handlePlaceOrder() {
    if (!publicSlug || readyItems.length === 0 || !quote) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await apiRequest<CreatedOrderResponse>('/public/orders', {
        method: 'POST',
        body: JSON.stringify({
          shop_slug: publicSlug,
          items: readyItems.map((u) => ({
            order_file_id: u.uploaded!.id,
            ...u.prefs,
          })),
          payment_method: paymentMethod,
          customer_note: customerNote.trim() || undefined,
          idempotency_key: idempotencyKey,
        }),
      });
      setCreatedOrder(res);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to submit order.');
    } finally {
      setSubmitting(false);
    }
  }

  if (shopQuery.isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-4">
        <div className="flex items-center gap-3 text-sm text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin text-primary" />
          Loading print shop...
        </div>
      </div>
    );
  }

  if (shopQuery.isError || !shop) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-4">
        <Card className="w-full max-w-md text-center">
          <CardHeader>
            <AlertCircle className="mx-auto h-8 w-8 text-destructive" />
            <CardTitle className="pt-2">Shop Not Found</CardTitle>
            <CardDescription>
              This QuickXerox shop link is invalid or no longer available.
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  if (createdOrder) {
    return (
      <div className="min-h-screen bg-background px-4 py-8">
        <div className="mx-auto max-w-lg space-y-6">
          <Card className="border-emerald-200">
            <CardHeader className="text-center">
              <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" />
              <CardTitle className="pt-2">Order Submitted!</CardTitle>
              <CardDescription>
                Show or save your order number for counter pickup at {shop.shop_name}.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <div className="rounded-lg bg-secondary/70 p-4 text-center">
                <p className="text-xs uppercase text-muted-foreground">Order Number</p>
                <p className="mt-1 font-mono text-xl font-bold text-foreground">
                  {createdOrder.order_number}
                </p>
              </div>

              <div className="space-y-2">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Order Status</span>
                  <Badge variant="warning">{createdOrder.order_status}</Badge>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Payment Method</span>
                  <span>{createdOrder.payment_method.replace(/_/g, ' ')}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Payment Status</span>
                  <Badge variant="outline">{createdOrder.payment_status}</Badge>
                </div>
                <div className="flex justify-between border-t pt-2 font-semibold">
                  <span>Total Amount</span>
                  <span>₹{createdOrder.total_amount.toFixed(2)}</span>
                </div>
              </div>

              <Link to={`/track/${createdOrder.tracking_token}`} className="block">
                <Button className="w-full" size="lg">
                  Track Order Status
                </Button>
              </Link>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background pb-16">
      {/* Top Branding Bar */}
      <header className="border-b bg-card px-4 py-3">
        <div className="mx-auto flex max-w-2xl items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <Printer className="h-4 w-4" />
            </div>
            <span className="text-sm font-semibold tracking-tight">QuickXerox</span>
          </div>
          <Badge variant={shop.is_available ? 'success' : 'destructive'}>
            {shop.is_available ? 'Accepting Orders' : 'Unavailable'}
          </Badge>
        </div>
      </header>

      <main className="mx-auto max-w-2xl space-y-5 px-4 pt-5">
        {/* Shop Info Card */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-xl">{shop.shop_name}</CardTitle>
            {shop.description ? <CardDescription>{shop.description}</CardDescription> : null}
          </CardHeader>
          <CardContent className="space-y-2 text-xs text-muted-foreground sm:text-sm">
            <p className="flex items-start gap-2">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <span>
                {shop.address}, {shop.city}, {shop.state} - {shop.pincode}
              </span>
            </p>
            <p className="flex items-center gap-2">
              <Phone className="h-4 w-4 shrink-0 text-primary" />
              <span>{shop.contact_number}</span>
            </p>
            <p className="flex items-center gap-2">
              <Clock className="h-4 w-4 shrink-0 text-primary" />
              <span>No account needed — upload documents, choose print options, and order.</span>
            </p>
          </CardContent>
        </Card>

        {!shop.is_available ? (
          <Card className="border-amber-200 bg-amber-50">
            <CardContent className="flex items-start gap-3 py-6 text-sm text-amber-900">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
              <div>
                <p className="font-semibold">Shop Currently Unavailable</p>
                <p className="mt-1">
                  {shop.unavailable_reason ?? 'This shop is not accepting orders right now.'}
                </p>
              </div>
            </CardContent>
          </Card>
        ) : (
          <>
            {/* Document Upload */}
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">1. Upload Your Documents</CardTitle>
                <CardDescription>
                  Supported: PDF, JPG, JPEG, PNG. Files are stored privately and deleted after
                  print completion.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <Label
                  htmlFor="customer_file_input"
                  className="flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-primary/40 bg-primary/5 px-4 py-6 text-center transition-colors hover:bg-primary/10"
                >
                  <Upload className="mb-2 h-6 w-6 text-primary" />
                  <span className="text-sm font-medium text-foreground">
                    Tap to select PDF or image files
                  </span>
                  <span className="mt-1 text-xs text-muted-foreground">
                    You can select multiple files
                  </span>
                </Label>
                <input
                  id="customer_file_input"
                  type="file"
                  multiple
                  accept=".pdf,.jpg,.jpeg,.png"
                  className="sr-only"
                  onChange={handleFilesSelected}
                />

                {uploads.map((item) => (
                  <div key={item.localId} className="space-y-3 rounded-lg border bg-card p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        {item.previewUrl ? (
                          <img
                            src={item.previewUrl}
                            alt={item.file.name}
                            className="h-10 w-10 rounded border object-cover"
                          />
                        ) : item.file.type === 'application/pdf' ? (
                          <FileText className="h-8 w-8 text-primary" />
                        ) : (
                          <ImageIcon className="h-8 w-8 text-primary" />
                        )}
                        <div>
                          <p className="text-sm font-medium text-foreground">{item.file.name}</p>
                          <p className="text-xs text-muted-foreground">
                            {Math.round(item.file.size / 1024)} KB
                            {item.uploaded ? ` • ${item.uploaded.page_count} page(s)` : ''}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1">
                        {item.status === 'UPLOADING' ? (
                          <Loader2 className="h-4 w-4 animate-spin text-primary" />
                        ) : null}
                        {item.status === 'UPLOAD_FAILED' ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => void uploadSingleFile(item)}
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                            Retry
                          </Button>
                        ) : null}
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          onClick={() => removeUpload(item.localId)}
                          aria-label="Remove file"
                        >
                          <Trash2 className="h-4 w-4 text-muted-foreground" />
                        </Button>
                      </div>
                    </div>

                    {item.error ? (
                      <p className="text-xs text-destructive">{item.error}</p>
                    ) : null}

                    {/* Per-file print preferences */}
                    {item.status === 'AVAILABLE' && item.uploaded ? (
                      <div className="grid grid-cols-2 gap-2 border-t pt-3 text-xs sm:grid-cols-3">
                        <div>
                          <Label className="text-[11px]">Service</Label>
                          <select
                            className="mt-1 h-9 w-full rounded-md border bg-background px-2"
                            value={item.prefs.service_type}
                            onChange={(e) =>
                              updatePrefs(item.localId, {
                                service_type: e.target.value as ServiceType,
                              })
                            }
                          >
                            {Array.from(new Set(shop.services.map((s) => s.service_type))).map(
                              (st) => (
                                <option key={st} value={st}>
                                  {st}
                                </option>
                              )
                            )}
                          </select>
                        </div>

                        <div>
                          <Label className="text-[11px]">Paper Size</Label>
                          <select
                            className="mt-1 h-9 w-full rounded-md border bg-background px-2"
                            value={item.prefs.paper_size}
                            onChange={(e) =>
                              updatePrefs(item.localId, { paper_size: e.target.value as PaperSize })
                            }
                          >
                            {Array.from(new Set(shop.services.map((s) => s.paper_size))).map(
                              (ps) => (
                                <option key={ps} value={ps}>
                                  {ps}
                                </option>
                              )
                            )}
                          </select>
                        </div>

                        <div>
                          <Label className="text-[11px]">Colour Mode</Label>
                          <select
                            className="mt-1 h-9 w-full rounded-md border bg-background px-2"
                            value={item.prefs.print_mode}
                            onChange={(e) =>
                              updatePrefs(item.localId, { print_mode: e.target.value as PrintMode })
                            }
                          >
                            {Array.from(new Set(shop.services.map((s) => s.print_mode))).map(
                              (pm) => (
                                <option key={pm} value={pm}>
                                  {pm === 'BLACK_AND_WHITE' ? 'Black & White' : 'Colour'}
                                </option>
                              )
                            )}
                          </select>
                        </div>

                        <div>
                          <Label className="text-[11px]">Sidedness</Label>
                          <select
                            className="mt-1 h-9 w-full rounded-md border bg-background px-2"
                            value={item.prefs.sidedness}
                            onChange={(e) =>
                              updatePrefs(item.localId, { sidedness: e.target.value as Sidedness })
                            }
                          >
                            {Array.from(new Set(shop.services.map((s) => s.sidedness))).map(
                              (sd) => (
                                <option key={sd} value={sd}>
                                  {sd === 'SINGLE_SIDED' ? 'Single-sided' : 'Double-sided'}
                                </option>
                              )
                            )}
                          </select>
                        </div>

                        <div>
                          <Label className="text-[11px]">Orientation</Label>
                          <select
                            className="mt-1 h-9 w-full rounded-md border bg-background px-2"
                            value={item.prefs.orientation}
                            onChange={(e) =>
                              updatePrefs(item.localId, {
                                orientation: e.target.value as Orientation,
                              })
                            }
                          >
                            {ORIENTATIONS.map((or) => (
                              <option key={or} value={or}>
                                {or}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <Label className="text-[11px]">Copies</Label>
                          <Input
                            type="number"
                            min={1}
                            max={500}
                            className="mt-1 h-9"
                            value={item.prefs.copies}
                            onChange={(e) =>
                              updatePrefs(item.localId, {
                                copies: Math.max(1, Number(e.target.value) || 1),
                              })
                            }
                          />
                        </div>

                        <div className="col-span-2 sm:col-span-3">
                          <Label className="text-[11px]">
                            Page Range (ALL or e.g. 1-5, 2,4,6)
                          </Label>
                          <Input
                            className="mt-1 h-9"
                            value={item.prefs.page_selection}
                            onChange={(e) =>
                              updatePrefs(item.localId, { page_selection: e.target.value })
                            }
                            placeholder="ALL"
                          />
                        </div>
                      </div>
                    ) : null}
                  </div>
                ))}
              </CardContent>
            </Card>

            {/* Price Quote & Payment Selection */}
            {readyItems.length > 0 ? (
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">2. Review Price &amp; Payment</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4 text-sm">
                  {quoting ? (
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Calculating shop price...
                    </div>
                  ) : quoteError ? (
                    <div className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                      {quoteError}
                    </div>
                  ) : quote ? (
                    <div className="space-y-2 rounded-md border bg-background/60 p-3">
                      {quote.items.map((qi) => (
                        <div key={qi.order_file_id} className="flex justify-between text-xs">
                          <span>
                            {qi.original_filename} ({qi.selected_page_count}p &times; {qi.copies}{' '}
                            copy, {qi.sheet_count * qi.copies} sheet(s))
                          </span>
                          <span className="font-medium">₹{qi.line_total.toFixed(2)}</span>
                        </div>
                      ))}
                      {quote.minimum_order_charge > quote.subtotal ? (
                        <div className="flex justify-between text-xs text-muted-foreground">
                          <span>Minimum order charge applied</span>
                          <span>₹{quote.minimum_order_charge.toFixed(2)}</span>
                        </div>
                      ) : null}
                      <div className="flex justify-between border-t pt-2 text-base font-semibold">
                        <span>Total (INR)</span>
                        <span>₹{quote.total_amount.toFixed(2)}</span>
                      </div>
                    </div>
                  ) : null}

                  <div className="space-y-2">
                    <Label>Payment Method</Label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('PAY_AT_SHOP')}
                        className={`rounded-md border p-3 text-left text-xs font-medium ${
                          paymentMethod === 'PAY_AT_SHOP'
                            ? 'border-primary bg-primary/10 text-primary'
                            : 'bg-card text-muted-foreground'
                        }`}
                      >
                        Pay at Shop
                        <span className="mt-0.5 block font-normal text-muted-foreground">
                          Pay at counter pickup
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('ONLINE_PAYMENT')}
                        className={`rounded-md border p-3 text-left text-xs font-medium ${
                          paymentMethod === 'ONLINE_PAYMENT'
                            ? 'border-primary bg-primary/10 text-primary'
                            : 'bg-card text-muted-foreground'
                        }`}
                      >
                        Online Payment
                        <span className="mt-0.5 block font-normal text-muted-foreground">
                          Awaiting verification
                        </span>
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="customer_note">Note for Shop (Optional)</Label>
                    <Input
                      id="customer_note"
                      value={customerNote}
                      onChange={(e) => setCustomerNote(e.target.value)}
                      placeholder="e.g. Spiral bind together"
                    />
                  </div>

                  {submitError ? (
                    <div className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                      {submitError}
                    </div>
                  ) : null}

                  <Button
                    type="button"
                    size="lg"
                    className="w-full"
                    disabled={!quote || quoting || submitting}
                    onClick={() => void handlePlaceOrder()}
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Submitting Order...
                      </>
                    ) : (
                      `Confirm Order${quote ? ` • ₹${quote.total_amount.toFixed(2)}` : ''}`
                    )}
                  </Button>
                </CardContent>
              </Card>
            ) : null}
          </>
        )}
      </main>
    </div>
  );
}
