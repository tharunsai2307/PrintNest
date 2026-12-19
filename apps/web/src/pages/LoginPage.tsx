import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, Loader2, Printer, Shield, Store } from 'lucide-react';
import { signInSchema } from '@quickxerox/shared';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { isWebEnvConfigured } from '@/lib/env';

export function LoginPage() {
  const { signIn, isAuthenticated, role, sessionExpired, authError, clearSessionNotice } =
    useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (isAuthenticated && role) {
      navigate(role === 'PLATFORM_ADMIN' ? '/admin' : '/owner', { replace: true });
    }
  }, [isAuthenticated, role, navigate]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    clearSessionNotice();
    setSubmitError(null);
    setFieldErrors({});

    const parsed = signInSchema.safeParse({ email, password });
    if (!parsed.success) {
      const errors: { email?: string; password?: string } = {};
      for (const issue of parsed.error.issues) {
        if (issue.path[0] === 'email') errors.email = issue.message;
        if (issue.path[0] === 'password') errors.password = issue.message;
      }
      setFieldErrors(errors);
      return;
    }

    setIsSubmitting(true);
    try {
      const userRole = await signIn(parsed.data.email, parsed.data.password);
      navigate(userRole === 'PLATFORM_ADMIN' ? '/admin' : '/owner', { replace: true });
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Sign-in failed. Please check your credentials.'
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  const displayError = submitError || (sessionExpired ? authError : null);
  const showDemoLogin =
    import.meta.env.DEV || import.meta.env.VITE_ENABLE_DEMO_LOGIN === 'true';

  async function handleDemoLogin(demoRole: 'SHOP_OWNER' | 'PLATFORM_ADMIN') {
    const demoEmail =
      demoRole === 'SHOP_OWNER'
        ? import.meta.env.VITE_DEMO_OWNER_EMAIL || 'owner@quickxerox.local'
        : import.meta.env.VITE_DEMO_ADMIN_EMAIL || 'admin@quickxerox.local';
    const demoPassword =
      demoRole === 'SHOP_OWNER'
        ? import.meta.env.VITE_DEMO_OWNER_PASSWORD || 'DemoOwner@123'
        : import.meta.env.VITE_DEMO_ADMIN_PASSWORD || 'DemoAdmin@123456';

    setEmail(demoEmail);
    setPassword(demoPassword);
    clearSessionNotice();
    setSubmitError(null);
    setFieldErrors({});
    setIsSubmitting(true);

    try {
      const userRole = await signIn(demoEmail, demoPassword);
      navigate(userRole === 'PLATFORM_ADMIN' ? '/admin' : '/owner', { replace: true });
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : 'Demo login failed. Run "npm run seed:demo --workspace=apps/api" first.'
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background px-4 py-12">
      <Link to="/" className="mb-8 flex items-center gap-2.5">
        <div className="flex h-9 w-9 items-center justify-center rounded-md bg-primary text-primary-foreground">
          <Printer className="h-5 w-5" />
        </div>
        <span className="text-xl font-semibold tracking-tight text-foreground">QuickXerox</span>
      </Link>

      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>Sign in to your account</CardTitle>
          <CardDescription>
            For registered shop owners and platform administrators.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {!isWebEnvConfigured ? (
            <div className="mb-4 flex items-start gap-2.5 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Supabase environment variables are not configured. Set{' '}
                <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> in{' '}
                <code>apps/web/.env</code>.
              </span>
            </div>
          ) : null}

          {displayError ? (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2.5 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{displayError}</span>
            </div>
          ) : null}

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4" noValidate>
            <div className="space-y-1.5">
              <Label htmlFor="email">Email address</Label>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                placeholder="owner@printshop.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={isSubmitting}
              />
              {fieldErrors.email ? (
                <p className="text-xs text-destructive">{fieldErrors.email}</p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="password">Password</Label>
                <Link
                  to="/forgot-password"
                  className="text-xs font-medium text-primary hover:underline"
                >
                  Forgot password?
                </Link>
              </div>
              <Input
                id="password"
                type="password"
                autoComplete="current-password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={isSubmitting}
              />
              {fieldErrors.password ? (
                <p className="text-xs text-destructive">{fieldErrors.password}</p>
              ) : null}
            </div>

            <Button type="submit" className="w-full" disabled={isSubmitting || !isWebEnvConfigured}>
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Signing in...
                </>
              ) : (
                'Sign In'
              )}
            </Button>

            <p className="text-center text-xs text-muted-foreground">
              New print shop owner?{' '}
              <Link to="/register" className="font-medium text-primary hover:underline">
                Register your shop
              </Link>
            </p>
          </form>

          {showDemoLogin ? (
            <div className="mt-6 border-t pt-4">
              <p className="mb-2.5 text-center text-xs font-medium text-muted-foreground">
                One-Tap Demo Login (Local Dev)
              </p>
              <div className="grid grid-cols-2 gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isSubmitting || !isWebEnvConfigured}
                  onClick={() => void handleDemoLogin('SHOP_OWNER')}
                >
                  <Store className="h-3.5 w-3.5" />
                  Shop Owner
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isSubmitting || !isWebEnvConfigured}
                  onClick={() => void handleDemoLogin('PLATFORM_ADMIN')}
                >
                  <Shield className="h-3.5 w-3.5" />
                  Platform Admin
                </Button>
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <p className="mt-6 text-center text-xs text-muted-foreground">
        Walk-in customers do not need an account. Scan a shop&apos;s QR code at the counter.
      </p>
    </div>
  );
}
