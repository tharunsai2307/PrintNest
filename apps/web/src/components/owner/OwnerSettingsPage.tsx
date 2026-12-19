import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Shop } from '@quickxerox/shared';
import { CheckCircle2, Loader2, Save } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';

export function OwnerSettingsPage() {
  const queryClient = useQueryClient();
  const [minOrderCharge, setMinOrderCharge] = useState(0);
  const [contactNumber, setContactNumber] = useState('');
  const [isAcceptingOrders, setIsAcceptingOrders] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const shopQuery = useQuery({
    queryKey: ['owner-shop-me'],
    queryFn: () => apiRequest<{ shop: Shop | null }>('/shops/me'),
  });

  const shop = shopQuery.data?.shop;

  useEffect(() => {
    if (shop) {
      setMinOrderCharge(Number(shop.minimum_order_charge ?? 0));
      setContactNumber(shop.contact_number);
      setIsAcceptingOrders(shop.is_accepting_orders);
    }
  }, [shop]);

  const updateMutation = useMutation({
    mutationFn: () =>
      apiRequest('/owner/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          minimum_order_charge: minOrderCharge,
          contact_number: contactNumber,
          is_accepting_orders: isAcceptingOrders,
        }),
      }),
    onSuccess: () => {
      setSavedNotice('Shop operational settings saved.');
      void queryClient.invalidateQueries({ queryKey: ['owner-shop-me'] });
      void queryClient.invalidateQueries({ queryKey: ['owner-qr'] });
    },
  });

  if (shopQuery.isLoading) {
    return (
      <Card>
        <CardContent className="flex items-center gap-3 py-10 text-sm text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin text-primary" />
          Loading shop settings...
        </CardContent>
      </Card>
    );
  }

  if (!shop) {
    return (
      <Card>
        <CardContent className="py-10 text-sm text-muted-foreground">
          Complete your shop application before configuring operational settings.
        </CardContent>
      </Card>
    );
  }

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSavedNotice(null);
    updateMutation.mutate();
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-foreground">Shop Settings</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage order intake, minimum order charges, and counter contact details.
          </p>
        </div>
        <Badge variant={shop.shop_status === 'ACTIVE' ? 'success' : 'warning'}>
          {shop.shop_status}
        </Badge>
      </div>

      <Card className="max-w-xl">
        <CardHeader>
          <CardTitle className="text-base">{shop.shop_name}</CardTitle>
          <CardDescription>Public slug: /shop/{shop.public_slug}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSave} className="space-y-4">
            {savedNotice ? (
              <div className="flex items-center gap-2 rounded border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
                <CheckCircle2 className="h-4 w-4" />
                <span>{savedNotice}</span>
              </div>
            ) : null}

            <div className="space-y-1.5">
              <Label htmlFor="min_charge">Minimum Order Charge (INR)</Label>
              <Input
                id="min_charge"
                type="number"
                min="0"
                step="1"
                value={minOrderCharge}
                onChange={(e) => setMinOrderCharge(Number(e.target.value))}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="shop_contact">Contact Number</Label>
              <Input
                id="shop_contact"
                value={contactNumber}
                onChange={(e) => setContactNumber(e.target.value)}
              />
            </div>

            <label className="flex items-center gap-2.5 text-sm">
              <input
                type="checkbox"
                checked={isAcceptingOrders}
                disabled={shop.shop_status !== 'ACTIVE'}
                onChange={(e) => setIsAcceptingOrders(e.target.checked)}
              />
              <span>
                Accepting new customer QR orders{' '}
                {shop.shop_status !== 'ACTIVE' ? '(Requires ACTIVE shop status)' : ''}
              </span>
            </label>

            <Button type="submit" disabled={updateMutation.isPending}>
              <Save className="h-4 w-4" />
              Save Settings
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
