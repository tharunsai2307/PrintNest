import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  PAPER_SIZES,
  PRICING_UNITS,
  PRINT_MODES,
  SERVICE_TYPES,
  SIDEDNESS_OPTIONS,
  type PaperSize,
  type PricingUnit,
  type PrintMode,
  type ServiceType,
  type ShopPricing,
  type Sidedness,
} from '@quickxerox/shared';
import { AlertCircle, Calculator, Loader2, Plus } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';

export function OwnerPricingPage() {
  const queryClient = useQueryClient();

  const [serviceType, setServiceType] = useState<ServiceType>('PRINTING');
  const [paperSize, setPaperSize] = useState<PaperSize>('A4');
  const [printMode, setPrintMode] = useState<PrintMode>('BLACK_AND_WHITE');
  const [sidedness, setSidedness] = useState<Sidedness>('SINGLE_SIDED');
  const [pricingUnit, setPricingUnit] = useState<PricingUnit>('PER_PAGE');
  const [pricePerPage, setPricePerPage] = useState<number>(2);
  const [customLabel, setCustomLabel] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  // Live preview calculator state
  const [previewPages, setPreviewPages] = useState(10);
  const [previewCopies, setPreviewCopies] = useState(1);

  const pricingQuery = useQuery({
    queryKey: ['owner-pricing'],
    queryFn: () =>
      apiRequest<{ pricing: ShopPricing[]; minimum_order_charge: number }>('/owner/pricing'),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiRequest('/owner/pricing', {
        method: 'POST',
        body: JSON.stringify({
          service_type: serviceType,
          paper_size: paperSize,
          print_mode: printMode,
          sidedness,
          pricing_unit: pricingUnit,
          price_per_page: pricePerPage,
          custom_label: customLabel.trim() || null,
          is_active: true,
        }),
      }),
    onSuccess: () => {
      setFormError(null);
      setCustomLabel('');
      void queryClient.invalidateQueries({ queryKey: ['owner-pricing'] });
    },
    onError: (err) => {
      setFormError(err instanceof Error ? err.message : 'Unable to add pricing rule.');
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Partial<ShopPricing> }) =>
      apiRequest(`/owner/pricing/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['owner-pricing'] });
    },
  });

  const rules = pricingQuery.data?.pricing ?? [];
  const minCharge = pricingQuery.data?.minimum_order_charge ?? 0;

  // Preview calculation matching backend pricing-engine rules
  const previewSheets =
    sidedness === 'DOUBLE_SIDED' ? Math.ceil(previewPages / 2) : previewPages;
  const previewBillable =
    pricingUnit === 'PER_SHEET'
      ? previewSheets * previewCopies
      : pricingUnit === 'PER_DOCUMENT'
        ? previewCopies
        : previewPages * previewCopies;
  const previewTotal = Math.max(minCharge, (Math.round(pricePerPage * 100) * previewBillable) / 100);

  function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    createMutation.mutate();
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-foreground">
          Pricing &amp; Services (INR)
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Configure your shop&apos;s per-service rates. Updating prices never alters historical
          orders.
        </p>
      </div>

      {/* Add Service Rule + Live Price Preview */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">Add New Service Rate</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreate} className="space-y-4">
              {formError ? (
                <div className="flex items-center gap-2 rounded border border-red-200 bg-red-50 p-2.5 text-xs text-red-700">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              ) : null}

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <Label className="text-xs">Service</Label>
                  <select
                    className="mt-1 h-9 w-full rounded-md border bg-card px-2 text-sm"
                    value={serviceType}
                    onChange={(e) => setServiceType(e.target.value as ServiceType)}
                  >
                    {SERVICE_TYPES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <Label className="text-xs">Paper Size</Label>
                  <select
                    className="mt-1 h-9 w-full rounded-md border bg-card px-2 text-sm"
                    value={paperSize}
                    onChange={(e) => setPaperSize(e.target.value as PaperSize)}
                  >
                    {PAPER_SIZES.map((ps) => (
                      <option key={ps} value={ps}>
                        {ps}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <Label className="text-xs">Colour Mode</Label>
                  <select
                    className="mt-1 h-9 w-full rounded-md border bg-card px-2 text-sm"
                    value={printMode}
                    onChange={(e) => setPrintMode(e.target.value as PrintMode)}
                  >
                    {PRINT_MODES.map((pm) => (
                      <option key={pm} value={pm}>
                        {pm === 'BLACK_AND_WHITE' ? 'Black & White' : 'Colour'}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <Label className="text-xs">Sidedness</Label>
                  <select
                    className="mt-1 h-9 w-full rounded-md border bg-card px-2 text-sm"
                    value={sidedness}
                    onChange={(e) => setSidedness(e.target.value as Sidedness)}
                  >
                    {SIDEDNESS_OPTIONS.map((sd) => (
                      <option key={sd} value={sd}>
                        {sd === 'SINGLE_SIDED' ? 'Single-sided' : 'Double-sided'}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <Label className="text-xs">Pricing Unit</Label>
                  <select
                    className="mt-1 h-9 w-full rounded-md border bg-card px-2 text-sm"
                    value={pricingUnit}
                    onChange={(e) => setPricingUnit(e.target.value as PricingUnit)}
                  >
                    {PRICING_UNITS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <Label className="text-xs">Price (INR)</Label>
                  <Input
                    type="number"
                    min="0"
                    step="0.5"
                    className="mt-1 h-9"
                    value={pricePerPage}
                    onChange={(e) => setPricePerPage(Number(e.target.value))}
                  />
                </div>
              </div>

              {serviceType === 'OTHER' ? (
                <div>
                  <Label className="text-xs">Custom Service Label</Label>
                  <Input
                    className="mt-1 h-9"
                    value={customLabel}
                    onChange={(e) => setCustomLabel(e.target.value)}
                    placeholder="e.g. Spiral Binding"
                  />
                </div>
              ) : null}

              <Button type="submit" size="sm" disabled={createMutation.isPending}>
                <Plus className="h-4 w-4" />
                Add Pricing Rule
              </Button>
            </form>
          </CardContent>
        </Card>

        {/* Live Price Preview */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Calculator className="h-4 w-4 text-primary" />
              Price Preview
            </CardTitle>
            <CardDescription>Verify calculated INR total before saving</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label className="text-xs">Pages</Label>
                <Input
                  type="number"
                  min={1}
                  className="mt-1 h-8"
                  value={previewPages}
                  onChange={(e) => setPreviewPages(Math.max(1, Number(e.target.value) || 1))}
                />
              </div>
              <div>
                <Label className="text-xs">Copies</Label>
                <Input
                  type="number"
                  min={1}
                  className="mt-1 h-8"
                  value={previewCopies}
                  onChange={(e) => setPreviewCopies(Math.max(1, Number(e.target.value) || 1))}
                />
              </div>
            </div>
            <div className="rounded-md border bg-background/60 p-3 text-xs space-y-1">
              <p>Physical sheets/copy: {previewSheets}</p>
              <p>Billable units: {previewBillable}</p>
              <p>Minimum order charge: ₹{minCharge.toFixed(2)}</p>
              <p className="pt-1 text-sm font-semibold text-foreground">
                Estimated Total: ₹{previewTotal.toFixed(2)}
              </p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Existing Pricing Table */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Configured Service Rates</CardTitle>
        </CardHeader>
        <CardContent>
          {pricingQuery.isLoading ? (
            <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading pricing rules...
            </div>
          ) : rules.length === 0 ? (
            <p className="py-6 text-sm text-muted-foreground">No pricing rules configured yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2">Service</th>
                    <th className="px-3 py-2">Paper</th>
                    <th className="px-3 py-2">Mode</th>
                    <th className="px-3 py-2">Sidedness</th>
                    <th className="px-3 py-2">Price (INR)</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {rules.map((r) => (
                    <tr key={r.id}>
                      <td className="px-3 py-2.5 font-medium">
                        {r.service_type}
                        {r.custom_label ? ` (${r.custom_label})` : ''}
                      </td>
                      <td className="px-3 py-2.5">{r.paper_size}</td>
                      <td className="px-3 py-2.5">
                        {r.print_mode === 'BLACK_AND_WHITE' ? 'B&W' : 'Colour'}
                      </td>
                      <td className="px-3 py-2.5">
                        {r.sidedness === 'SINGLE_SIDED' ? 'Single' : 'Double'}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-1">
                          <span>₹</span>
                          <Input
                            type="number"
                            min="0"
                            step="0.5"
                            defaultValue={Number(r.price_per_page)}
                            className="h-8 w-20"
                            onBlur={(e) => {
                              const nextVal = Number(e.target.value);
                              if (nextVal >= 0 && nextVal !== Number(r.price_per_page)) {
                                updateMutation.mutate({
                                  id: r.id,
                                  patch: { price_per_page: nextVal },
                                });
                              }
                            }}
                          />
                          <span className="text-xs text-muted-foreground">
                            /{r.pricing_unit.replace('PER_', '').toLowerCase()}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <Badge variant={r.is_active ? 'success' : 'secondary'}>
                          {r.is_active ? 'Active' : 'Disabled'}
                        </Badge>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={updateMutation.isPending}
                          onClick={() =>
                            updateMutation.mutate({
                              id: r.id,
                              patch: { is_active: !r.is_active },
                            })
                          }
                        >
                          {r.is_active ? 'Disable' : 'Enable'}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
