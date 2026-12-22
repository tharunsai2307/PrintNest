import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import QRCode from 'qrcode';
import { jsPDF } from 'jspdf';
import type { ShopQrCode } from '@quickxerox/shared';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  FileDown,
  Loader2,
  PowerOff,
  Printer,
  QrCode,
  RefreshCw,
} from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

interface OwnerQrResponse {
  shop: {
    id: string;
    shop_name: string;
    public_slug: string;
    shop_status: string;
    is_accepting_orders: boolean;
  };
  qr: ShopQrCode | null;
}

export function OwnerQrPage() {
  const queryClient = useQueryClient();
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const qrQuery = useQuery({
    queryKey: ['owner-qr'],
    queryFn: () => apiRequest<OwnerQrResponse>('/owner/qr'),
  });

  const generateMutation = useMutation({
    mutationFn: (regenerate: boolean) =>
      apiRequest<{ qr: ShopQrCode }>('/owner/qr/generate', {
        method: 'POST',
        body: JSON.stringify({ regenerate }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['owner-qr'] });
    },
  });

  const deactivateMutation = useMutation({
    mutationFn: () => apiRequest('/owner/qr/deactivate', { method: 'POST' }),
    onSuccess: () => {
      setQrDataUrl('');
      void queryClient.invalidateQueries({ queryKey: ['owner-qr'] });
    },
  });

  const activeQr = qrQuery.data?.qr ?? null;
  const shop = qrQuery.data?.shop;
  const displayQrUrl =
    activeQr && shop ? `${window.location.origin}/shop/${shop.public_slug}` : '';

  useEffect(() => {
    if (!displayQrUrl) {
      setQrDataUrl('');
      return;
    }
    void QRCode.toDataURL(displayQrUrl, {
      width: 480,
      margin: 2,
      color: { dark: '#0f172a', light: '#ffffff' },
    }).then(setQrDataUrl);
  }, [displayQrUrl]);

  async function handleCopyUrl() {
    if (!displayQrUrl) return;
    await navigator.clipboard.writeText(displayQrUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  function handleDownloadPng() {
    if (!qrDataUrl || !shop) return;
    const link = document.createElement('a');
    link.href = qrDataUrl;
    link.download = `${shop.public_slug}-quickxerox-qr.png`;
    link.click();
  }

  function handleDownloadPdf() {
    if (!qrDataUrl || !shop || !activeQr) return;
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    doc.setFontSize(22);
    doc.text('QuickXerox', 105, 30, { align: 'center' });
    doc.setFontSize(16);
    doc.text(shop.shop_name, 105, 44, { align: 'center' });
    doc.setFontSize(11);
    doc.text('Scan to upload documents and place your print order', 105, 56, {
      align: 'center',
    });
    doc.addImage(qrDataUrl, 'PNG', 55, 70, 100, 100);
    doc.setFontSize(10);
    doc.text(displayQrUrl, 105, 182, { align: 'center' });
    doc.save(`${shop.public_slug}-poster.pdf`);
  }

  if (qrQuery.isLoading) {
    return (
      <Card>
        <CardContent className="flex items-center gap-3 py-10 text-sm text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin text-primary" />
          Loading QR configuration...
        </CardContent>
      </Card>
    );
  }

  if (qrQuery.isError || !shop) {
    return (
      <Card className="border-red-200">
        <CardContent className="flex items-center gap-3 py-8 text-sm text-red-700">
          <AlertCircle className="h-5 w-5 shrink-0" />
          <span>
            {qrQuery.error instanceof Error
              ? qrQuery.error.message
              : 'Unable to load shop QR status.'}
          </span>
        </CardContent>
      </Card>
    );
  }

  if (shop.shop_status !== 'ACTIVE') {
    return (
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle>Counter QR Code</CardTitle>
            <Badge variant="warning">{shop.shop_status}</Badge>
          </div>
          <CardDescription>
            QR code generation is only available after your approved shop is activated by a
            platform administrator.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-foreground">
            Counter QR Code Management
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Display this QR code at your counter so walk-in customers can order without an account.
          </p>
        </div>
        <Badge variant="success">ACTIVE</Badge>
      </div>

      {!activeQr ? (
        <Card>
          <CardHeader>
            <CardTitle>Generate Your Shop QR Code</CardTitle>
            <CardDescription>
              Your shop is active. Generate your stable public QR code for{' '}
              <code>/shop/{shop.public_slug}</code>.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button
              onClick={() => generateMutation.mutate(false)}
              disabled={generateMutation.isPending}
            >
              <QrCode className="h-4 w-4" />
              Generate Shop QR Code
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          {/* Printable QR Poster Preview */}
          <Card className="print:border-0 print:shadow-none">
            <CardHeader className="text-center">
              <p className="text-xs font-semibold uppercase tracking-widest text-primary">
                QuickXerox
              </p>
              <CardTitle className="text-2xl">{shop.shop_name}</CardTitle>
              <CardDescription>
                Scan to upload PDF/images &amp; place your print order
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col items-center gap-4">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`QR Code for ${shop.shop_name}`}
                  className="h-64 w-64 rounded-lg border bg-white p-2"
                />
              ) : null}
              <p className="break-all text-center font-mono text-xs text-muted-foreground">
                {displayQrUrl}
              </p>
              <p className="text-[11px] text-muted-foreground">QR Version v{activeQr.version}</p>
            </CardContent>
          </Card>

          {/* Actions */}
          <Card className="print:hidden">
            <CardHeader>
              <CardTitle>Share &amp; Print Actions</CardTitle>
              <CardDescription>
                Download or print your counter poster, or copy the direct customer link.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" onClick={() => void handleCopyUrl()}>
                  {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  {copied ? 'Copied URL' : 'Copy Shop URL'}
                </Button>
                <Button type="button" variant="outline" onClick={handleDownloadPng}>
                  <Download className="h-4 w-4" />
                  Download PNG
                </Button>
                <Button type="button" variant="outline" onClick={handleDownloadPdf}>
                  <FileDown className="h-4 w-4" />
                  Download PDF Poster
                </Button>
                <Button type="button" variant="outline" onClick={() => window.print()}>
                  <Printer className="h-4 w-4" />
                  Print Poster
                </Button>
              </div>

              <div className="border-t pt-4">
                <p className="mb-2 text-xs text-muted-foreground">
                  Lifecycle controls (uses your stable public shop URL):
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={generateMutation.isPending}
                    onClick={() => generateMutation.mutate(true)}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Regenerate Version
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    disabled={deactivateMutation.isPending}
                    onClick={() => deactivateMutation.mutate()}
                  >
                    <PowerOff className="h-3.5 w-3.5" />
                    Deactivate QR
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
