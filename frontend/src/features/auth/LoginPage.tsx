import { startTransition, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '../../components/Button';
import { TextField } from '../../components/TextField';
import { PasswordField } from '../../components/PasswordField';
import { FormAlert } from '../../components/FormAlert';
import { ApiError } from '../../lib/apiClient';
import { SignInLayout } from './SignInLayout';
import { useAuth } from './AuthContext';
import { login } from './api';
import { loginSchema } from './schemas';

export function safeNext(next: string | null) {
  return next?.startsWith('/') && !next.startsWith('//') && !next.includes('\\') ? next : '/';
}
export function loginError(error: unknown) {
  if (!(error instanceof ApiError))
    return 'PunchList had a problem signing you in. Try again in a minute.';
  if (error.code === 'invalid_credentials')
    return 'Email or password is incorrect. Check both and try again.';
  if (error.code === 'account_locked')
    return `Too many failed attempts. Try again in ${Math.ceil((error.retryAfterSeconds ?? 900) / 60)} minutes, or reset your password.`;
  if (error.code === 'account_deactivated')
    return 'This account is turned off. Ask your project Admin to turn it back on.';
  if (error.status === 0) return "Can't reach PunchList. Check your connection and try again.";
  return 'PunchList had a problem signing you in. Try again in a minute.';
}
const banners: Record<string, string> = {
  expired: 'Your session ended. Sign in again to continue.',
  signed_out: 'You signed out.',
  password_reset: 'Password saved. Sign in with your new password.',
};

export function LoginPage() {
  const [params] = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [touched, setTouched] = useState({ email: false, password: false });
  const [alert, setAlert] = useState('');
  const [pending, setPending] = useState(false);
  const auth = useAuth();
  const navigate = useNavigate();
  const validation = loginSchema.safeParse({ email, password });
  const fieldErrors = validation.success ? {} : validation.error.flatten().fieldErrors;
  const banner = banners[params.get('reason') ?? ''];
  return (
    <SignInLayout>
      <form
        noValidate
        className="grid gap-5"
        onSubmit={async (event) => {
          event.preventDefault();
          if (pending) return;
          setTouched({ email: true, password: true });
          if (!validation.success) return;
          setPending(true);
          setAlert('');
          try {
            const payload = await login(email, password);
            startTransition(() => {
              auth.signIn(payload);
              navigate(safeNext(params.get('next')), { replace: true });
            });
          } catch (error) {
            setAlert(loginError(error));
            setPassword('');
            setTouched((value) => ({ ...value, password: false }));
          } finally {
            setPending(false);
          }
        }}
      >
        <div className="mb-1">
          <h2 className="t-h2">Welcome back</h2>
          <p className="t-meta mt-2 text-graphite">Sign in to your PunchList workspace.</p>
        </div>
        {banner && <FormAlert tone="info">{banner}</FormAlert>}
        {alert && <FormAlert focus>{alert}</FormAlert>}
        <TextField
          label="Email"
          type="email"
          autoComplete="username"
          inputMode="email"
          autoCapitalize="none"
          spellCheck={false}
          autoFocus={
            typeof window.matchMedia === 'function' &&
            window.matchMedia('(min-width: 1024px)').matches
          }
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          onBlur={() => setTouched((value) => ({ ...value, email: true }))}
          error={touched.email ? fieldErrors.email?.[0] : undefined}
        />
        <PasswordField
          label="Password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          onBlur={() => setTouched((value) => ({ ...value, password: true }))}
          error={touched.password ? fieldErrors.password?.[0] : undefined}
        />
        <Button
          variant="primary"
          type="submit"
          loading={pending}
          loadingLabel="Signing in…"
          className="mt-1 w-full"
        >
          Sign in
        </Button>
        <Button
          variant="quiet"
          to={`/forgot-password${email ? `?email=${encodeURIComponent(email)}` : ''}`}
          className="justify-self-center"
        >
          Forgot password?
        </Button>
      </form>
    </SignInLayout>
  );
}
