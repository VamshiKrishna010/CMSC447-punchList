import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ApiError } from '../../lib/apiClient';
import { Button } from '../../components/Button';
import { FormAlert } from '../../components/FormAlert';
import { PasswordField } from '../../components/PasswordField';
import { SignInLayout } from './SignInLayout';
import { PasswordRules } from './PasswordRules';
import { newPasswordSchema } from './schemas';
import { acceptInvitation, confirmReset } from './api';
import { useAuth } from './AuthContext';

export function NewPasswordForm({ invitation = false }: { invitation?: boolean }) {
  const [params] = useSearchParams();
  const token = params.get('token');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [pending, setPending] = useState(false);
  const [invalid, setInvalid] = useState(
    token ? '' : invitation ? 'token_invalid' : 'reset_token_expired',
  );
  const [error, setError] = useState('');
  const auth = useAuth();
  const navigate = useNavigate();
  const validation = newPasswordSchema.safeParse({ password, confirm });
  const errors = validation.success ? {} : validation.error.flatten().fieldErrors;
  if (invalid)
    return (
      <SignInLayout>
        <p className="t-strong">
          {invitation
            ? invalid === 'invitation_expired'
              ? 'This invitation has expired. Invitations work for 72 hours. Ask your project Admin to send a new one.'
              : "This invitation link isn't valid. Check that you opened the full link from your email."
            : 'This reset link has expired or was already used.'}
        </p>
        {!invitation && (
          <Button variant="primary" to="/forgot-password">
            Request a new link
          </Button>
        )}
      </SignInLayout>
    );
  return (
    <SignInLayout>
      <form
        noValidate
        className="grid gap-4"
        onSubmit={async (event) => {
          event.preventDefault();
          if (pending) return;
          setSubmitted(true);
          if (!validation.success || !token) return;
          setPending(true);
          setError('');
          try {
            if (invitation) {
              auth.signIn(await acceptInvitation(token, password));
              navigate('/', { replace: true });
            } else {
              await confirmReset(token, password);
              navigate('/login?reason=password_reset', { replace: true });
            }
          } catch (caught) {
            if (
              caught instanceof ApiError &&
              ['token_invalid', 'reset_token_expired', 'invitation_expired'].includes(caught.code)
            )
              setInvalid(caught.code);
            else setError("Can't save your password. Check your connection and try again.");
          } finally {
            setPending(false);
          }
        }}
      >
        <h2 className="t-h2">{invitation ? 'Set up your account' : 'Choose a new password'}</h2>
        {invitation && (
          <p className="t-meta text-graphite">
            You've been invited to PunchList. Choose a password to finish.
          </p>
        )}
        {error && <FormAlert focus>{error}</FormAlert>}
        <PasswordField
          label="New password"
          autoComplete="new-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={submitted ? errors.password?.[0] : undefined}
        />
        <PasswordRules password={password} />
        <PasswordField
          label="Confirm new password"
          autoComplete="new-password"
          value={confirm}
          onChange={(event) => setConfirm(event.target.value)}
          error={submitted ? errors.confirm?.[0] : undefined}
        />
        <Button
          variant="primary"
          type="submit"
          loading={pending}
          loadingLabel={invitation ? 'Setting password…' : 'Saving password…'}
        >
          {invitation ? 'Set password and sign in' : 'Save new password'}
        </Button>
      </form>
    </SignInLayout>
  );
}
