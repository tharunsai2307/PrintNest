import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Printer,
  QrCode,
  ShieldCheck,
  SlidersHorizontal,
  Store,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/contexts/AuthContext';

const steps = [
  {
    step: '01',
    title: 'Register & Verify Your Shop',
    description:
      'Submit your shop profile, operating hours, and location details for platform review and approval.',
    icon: Store,
  },
  {
    step: '02',
    title: 'Configure Pricing & Display QR',
    description:
      'Set per-page pricing for B&W, color, paper sizes, and binding, then place your shop QR code at the counter.',
    icon: QrCode,
  },
  {
    step: '03',
    title: 'Receive Walk-in Print Orders',
    description:
      'Customers scan your QR code to submit print jobs without creating an account or installing any app.',
    icon: Printer,
  },
];

const benefits = [
  {
    title: 'Zero Customer Friction',
    description:
      'Walk-in customers scan your counter QR code and order directly from their mobile browser—no sign-ups or app downloads.',
    icon: QrCode,
  },
  {
    title: 'Per-Shop Custom Pricing',
    description:
      'Maintain full control over your rates across A4, A3, single/double-sided, color, lamination, and binding services.',
    icon: SlidersHorizontal,
  },
  {
    title: 'Isolated Shop Operations',
    description:
      'Each print shop operates independently with strict tenant isolation—your pricing, orders, and records stay private.',
    icon: ShieldCheck,
  },
  {
    title: 'Built for Independent Shops',
    description:
      'Designed specifically for neighborhood Xerox centers, campus print shops, and commercial copy businesses.',
    icon: Building2,
  },
];

export function LandingPage() {
  const { isAuthenticated, role } = useAuth();
  const dashboardPath = role === 'PLATFORM_ADMIN' ? '/admin' : '/owner';

  return (
    <div className="flex min-h-screen flex-col bg-background">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b bg-card/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link to="/" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <Printer className="h-5 w-5" />
            </div>
            <span className="text-lg font-semibold tracking-tight text-foreground">
              QuickXerox
            </span>
          </Link>

          <nav className="hidden items-center gap-6 text-sm font-medium text-muted-foreground md:flex">
            <a href="#how-it-works" className="hover:text-foreground">
              How It Works
            </a>
            <a href="#benefits" className="hover:text-foreground">
              Benefits
            </a>
          </nav>

          <div className="flex items-center gap-3">
            {isAuthenticated ? (
              <Link to={dashboardPath}>
                <Button size="sm">
                  Go to Dashboard
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>
            ) : (
              <Link to="/login">
                <Button size="sm">
                  Owner Sign In
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero Section */}
        <section className="border-b bg-card py-16 sm:py-24">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="max-w-3xl">
              <div className="inline-flex items-center gap-2 rounded-full border bg-secondary px-3 py-1 text-xs font-medium text-foreground">
                <CheckCircle2 className="h-3.5 w-3.5 text-primary" />
                Multi-Tenant SaaS for Independent Print Shops
              </div>
              <h1 className="mt-6 text-3xl font-bold tracking-tight text-foreground sm:text-5xl">
                Modern counter ordering for independent Xerox &amp; printing shops.
              </h1>
              <p className="mt-5 text-base leading-relaxed text-muted-foreground sm:text-lg">
                QuickXerox connects local printing shops with walk-in customers through
                shop-specific QR codes. Eliminate USB-drive bottlenecks and messaging-app
                clutter while keeping complete control over your pricing and workflow.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-4">
                <Link to={isAuthenticated ? dashboardPath : '/register'}>
                  <Button size="lg">
                    {isAuthenticated ? 'Open Dashboard' : 'Register Your Shop'}
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </Link>
                {!isAuthenticated ? (
                  <Link to="/login">
                    <Button variant="outline" size="lg">
                      Owner Sign In
                    </Button>
                  </Link>
                ) : null}
              </div>
            </div>
          </div>
        </section>

        {/* How It Works */}
        <section id="how-it-works" className="py-16 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="max-w-2xl">
              <h2 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
                How QuickXerox works for printing shops
              </h2>
              <p className="mt-3 text-muted-foreground">
                A streamlined operational workflow built around walk-in print counters.
              </p>
            </div>

            <div className="mt-10 grid gap-6 md:grid-cols-3">
              {steps.map((item) => {
                const Icon = item.icon;
                return (
                  <Card key={item.step} className="relative">
                    <CardHeader>
                      <div className="mb-2 flex items-center justify-between">
                        <div className="flex h-10 w-10 items-center justify-center rounded-md bg-primary/10 text-primary">
                          <Icon className="h-5 w-5" />
                        </div>
                        <span className="text-xs font-semibold tracking-wider text-muted-foreground">
                          STEP {item.step}
                        </span>
                      </div>
                      <CardTitle>{item.title}</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <CardDescription className="text-sm leading-relaxed">
                        {item.description}
                      </CardDescription>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </div>
        </section>

        {/* Benefits */}
        <section id="benefits" className="border-t bg-card py-16 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="max-w-2xl">
              <h2 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
                Built for reliability, speed, and tenant privacy
              </h2>
              <p className="mt-3 text-muted-foreground">
                Every shop on QuickXerox runs in its own isolated operational boundary.
              </p>
            </div>

            <div className="mt-10 grid gap-6 sm:grid-cols-2">
              {benefits.map((benefit) => {
                const Icon = benefit.icon;
                return (
                  <Card key={benefit.title} className="bg-background/50">
                    <CardHeader className="flex flex-row items-start gap-4 space-y-0">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border bg-card text-primary">
                        <Icon className="h-5 w-5" />
                      </div>
                      <div className="space-y-1.5">
                        <CardTitle className="text-base">{benefit.title}</CardTitle>
                        <CardDescription className="text-sm leading-relaxed">
                          {benefit.description}
                        </CardDescription>
                      </div>
                    </CardHeader>
                  </Card>
                );
              })}
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t bg-card py-8">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-4 px-4 text-sm text-muted-foreground sm:flex-row sm:items-center sm:px-6">
          <div className="flex items-center gap-2 font-medium text-foreground">
            <Printer className="h-4 w-4 text-primary" />
            <span>QuickXerox</span>
          </div>
          <div className="flex flex-wrap items-center gap-6">
            <Link to="/login" className="hover:text-foreground">
              Owner &amp; Admin Sign In
            </Link>
            <Link to="/forgot-password" className="hover:text-foreground">
              Reset Password
            </Link>
          </div>
          <p className="text-xs">
            &copy; {new Date().getFullYear()} QuickXerox. Multi-tenant print shop platform.
          </p>
        </div>
      </footer>
    </div>
  );
}
