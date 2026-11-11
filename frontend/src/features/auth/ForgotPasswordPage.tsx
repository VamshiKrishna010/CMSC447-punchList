import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '../../components/Button';
import { FormAlert } from '../../components/FormAlert';
import { TextField } from '../../components/TextField';
import { SignInLayout } from './SignInLayout';
import { emailSchema } from './schemas';
import { requestReset } from './api';

export function ForgotPasswordPage() {
  const [params] = useSearchParams();
  const [email, setEmail] = useState(params.get('email') ?? '');
  const [submitted, setSubmitted] = useState(false);
  const [sent, setSent] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const validation = emailSchema.safeParse(email);
  return (
    <SignInLayout>
      {sent ? (
        <div className="grid gap-4">
          <h2 className="t-h2">Check your email</h2>
          <p className="t-meta text-graphite">
            If an account exists for {email}, a reset link is on its way. It expires in 60 minutes.
          </p>
          <Button to="/login">Back to sign in</Button>
        </div>
      ) : (
        <form
          noValidate
          className="grid gap-4"
          onSubmit={async (event) => {
            event.preventDefault();
            if (pending) return;
            setSubmitted(true);
            if (!validation.success) return;
            setPending(true);
            setError('');
            try {
              await requestReset(email);
              setSent(true);
            } catch {
              setError("Can't send the reset link. Check your connection and try again.");
            } finally {
              setPending(false);
            }
          }}
        >
          <h2 className="t-h2">Reset your password</h2>
          <p className="t-meta text-graphite">
            Enter the email you sign in with. We'll send a link that works for 60 minutes.
          </p>
          {error && <FormAlert focus>{error}</FormAlert>}
          <TextField
            label="Email"
            type="email"
            autoComplete="username"
            inputMode="email"
            autoCapitalize="none"
            spellCheck={false}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            error={
              submitted && !validation.success ? validation.error.issues[0].message : undefined
            }
          />
          <Button
            variant="primary"
            type="submit"
            loading={pending}
            loadingLabel="Sending reset link…"
          >
            Send reset link
          </Button>
          <Button variant="quiet" to="/login" className="justify-self-start">
            Back to sign in
          </Button>
        </form>
      )}
    </SignInLayout>
  );
}
