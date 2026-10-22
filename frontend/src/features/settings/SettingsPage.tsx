import { useEffect, useId, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BellIcon, LockKeyIcon, PaletteIcon, UserCircleIcon } from '@phosphor-icons/react';
import { PageHeader } from '../../components/PageHeader';
import { TextField } from '../../components/TextField';
import { PasswordField } from '../../components/PasswordField';
import { Button } from '../../components/Button';
import { FormAlert } from '../../components/FormAlert';
import { useAuth } from '../auth/AuthContext';
import { newPasswordSchema } from '../auth/schemas';
import { useAppearance } from './AppearanceContext';
import { useProjects } from '../dashboard/api';
import { RoleChip } from '../../components/RoleChip';
import { ROLE_LABEL } from '../../lib/types';
import type { ProjectRole } from '../../lib/types';

const sections = [
  { id: 'profile', label: 'My Profile', icon: UserCircleIcon },
  { id: 'security', label: 'Security', icon: LockKeyIcon },
  { id: 'notifications', label: 'Notifications', icon: BellIcon },
  { id: 'appearance', label: 'Appearance', icon: PaletteIcon },
] as const;

function AccountIdentity() {
  const { user } = useAuth();
  const projects = useProjects();
  const roleOrder: ProjectRole[] = ['admin', 'power_collaborator', 'collaborator'];
  const roles = projects.isSuccess
    ? roleOrder.filter((role) => projects.data.some((project) => project.my_role === role))
    : [];
  return (
    <div className="border-b border-rule pb-5">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="t-title">
          {user?.first_name} {user?.last_name}
        </h3>
        <div aria-label="Your project roles" className="flex flex-wrap gap-2">
          {roles.map((role) => (
            <RoleChip key={role} role={role} />
          ))}
        </div>
      </div>
      {projects.isPending ? (
        <p role="status" className="t-meta mt-2 text-graphite">
          Loading account roles…
        </p>
      ) : projects.isError ? (
        <div className="t-meta mt-2 text-graphite">
          <p>Account roles are unavailable.</p>
          <Button
            variant="quiet"
            onClick={() => {
              void projects.refetch();
            }}
          >
            Retry roles
          </Button>
        </div>
      ) : !roles.length ? (
        <p className="t-meta mt-2 text-graphite">No project role assigned yet.</p>
      ) : (
        <details className="t-meta mt-2 text-graphite">
          <summary className="flex min-h-11 cursor-pointer items-center underline underline-offset-4">
            View roles by project
          </summary>
          <p className="mb-3">Your role and permissions can be different in each project.</p>
          <ul className="grid gap-3">
            {projects.data?.map((project) => (
              <li key={project.id} className="flex flex-wrap items-baseline justify-between gap-2">
                <span>{project.name}</span>
                <span className="font-semibold text-ink">{ROLE_LABEL[project.my_role]}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function ProfileSettings() {
  const { user } = useAuth();
  const [name, setName] = useState(`${user?.first_name ?? ''} ${user?.last_name ?? ''}`.trim());
  const [company, setCompany] = useState(user?.company.name ?? '');
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const [photoError, setPhotoError] = useState('');
  const [nameError, setNameError] = useState('');
  const [companyError, setCompanyError] = useState('');
  const [message, setMessage] = useState('');
  const uploadId = useId();
  useEffect(() => {
    if (!photo) return;
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);
  function submit(event: FormEvent) {
    event.preventDefault();
    const invalidName = !name.trim()
      ? 'Enter your full name.'
      : name.trim().length > 100
        ? 'Use 100 characters or fewer.'
        : '';
    const invalidCompany = company.trim().length > 150 ? 'Use 150 characters or fewer.' : '';
    setNameError(invalidName);
    setCompanyError(invalidCompany);
    setMessage(
      invalidName || invalidCompany || photoError
        ? 'Review the highlighted fields.'
        : 'Profile updates are not supported by the server yet. Your changes have not been saved.',
    );
  }
  return (
    <form noValidate onSubmit={submit} className="settings-form">
      <div>
        <h2 className="t-h2">My Profile</h2>
        <p className="t-meta mt-2 text-graphite">Your account details and profile picture.</p>
      </div>
      <p className="settings-notice">
        Preview only. Profile edits and photos stay on this page and are not uploaded or saved.
      </p>
      <AccountIdentity />
      <div className="flex flex-wrap items-center gap-4">
        <div className="settings-avatar">
          {preview ? (
            <img
              src={preview}
              alt="Profile picture preview"
              className="size-full rounded-full object-cover"
              onError={() => {
                setPreview('');
                setPhotoError('This image could not be opened. Choose another image.');
              }}
            />
          ) : (
            <span aria-label="Profile initials">
              {user?.first_name[0]}
              {user?.last_name[0]}
            </span>
          )}
        </div>
        <div className="min-w-0">
          <label htmlFor={uploadId} className="settings-upload">
            {photo ? 'Change photo' : 'Upload photo'}
          </label>
          <input
            id={uploadId}
            aria-describedby={`${uploadId}-hint${photoError ? ` ${uploadId}-error` : ''}`}
            aria-invalid={!!photoError}
            className="sr-only settings-file"
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (!file) return;
              setMessage('');
              if (
                !['image/png', 'image/jpeg', 'image/webp'].includes(file.type) ||
                file.size > 5 * 1024 * 1024
              ) {
                setPhotoError('Choose a PNG, JPEG, or WebP image up to 5 MB.');
                return;
              }
              setPhotoError('');
              setPhoto(file);
            }}
          />
          <p id={`${uploadId}-hint`} className="t-meta mt-2 text-graphite">
            PNG, JPEG, or WebP. Maximum 5 MB.
          </p>
          {photoError && (
            <p id={`${uploadId}-error`} role="alert" className="t-meta mt-2">
              {photoError}
            </p>
          )}
        </div>
      </div>
      <TextField
        label="Full name"
        autoComplete="name"
        value={name}
        maxLength={101}
        error={nameError}
        onChange={(event) => {
          setName(event.target.value);
          setNameError('');
          setMessage('');
        }}
      />
      <TextField
        label="Email address"
        type="email"
        autoComplete="email"
        value={user?.email ?? ''}
        readOnly
        hint="Email changes are not supported by the current authentication system."
      />
      <TextField
        label="Company or organization (optional)"
        autoComplete="organization"
        value={company}
        error={companyError}
        maxLength={151}
        onChange={(event) => {
          setCompany(event.target.value);
          setCompanyError('');
          setMessage('');
        }}
      />
      {message && <FormAlert>{message}</FormAlert>}
      <div>
        <Button type="submit" variant="primary">
          Save Changes
        </Button>
      </div>
    </form>
  );
}

function SecuritySettings() {
  const { signOut } = useAuth();
  const navigate = useNavigate();
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState('');
  const [loggingOut, setLoggingOut] = useState(false);
  function submit(event: FormEvent) {
    event.preventDefault();
    const next: Record<string, string> = {};
    if (!current) next.current = 'Enter your current password.';
    const result = newPasswordSchema.safeParse({ password, confirm });
    if (!result.success)
      for (const issue of result.error.issues) next[String(issue.path[0])] ??= issue.message;
    if (current && password === current)
      next.password = 'Choose a different password from your current password.';
    setErrors(next);
    if (Object.keys(next).length) {
      setMessage('Review the highlighted fields.');
      return;
    }
    setCurrent('');
    setPassword('');
    setConfirm('');
    setMessage(
      'Password changes are not supported by the server yet. Your password has not changed. Use the password reset flow to reset it.',
    );
  }
  return (
    <div className="settings-form">
      <div>
        <h2 className="t-h2">Security</h2>
        <p className="t-meta mt-2 text-graphite">Manage your password and current session.</p>
      </div>
      <p className="settings-notice">
        Changing your password here is not available yet. You can{' '}
        <Link to="/forgot-password" className="font-semibold underline">
          request a password reset
        </Link>
        .
      </p>
      <form noValidate onSubmit={submit} className="grid gap-5">
        <PasswordField
          label="Current Password"
          autoComplete="current-password"
          value={current}
          error={errors.current}
          onChange={(event) => {
            setCurrent(event.target.value);
            setMessage('');
          }}
        />
        <PasswordField
          label="New Password"
          autoComplete="new-password"
          value={password}
          error={errors.password}
          hint="Use at least 12 characters, including a letter and a number."
          onChange={(event) => {
            setPassword(event.target.value);
            setMessage('');
          }}
        />
        <PasswordField
          label="Confirm New Password"
          autoComplete="new-password"
          value={confirm}
          error={errors.confirm}
          onChange={(event) => {
            setConfirm(event.target.value);
            setMessage('');
          }}
        />
        {message && <FormAlert>{message}</FormAlert>}
        <div>
          <Button type="submit" variant="primary">
            Change Password
          </Button>
        </div>
      </form>
      <div className="border-t border-rule pt-6">
        <h3 className="t-strong">Current session</h3>
        <p className="t-meta mt-2 mb-4 text-graphite">Log out of PunchList on this browser.</p>
        <Button
          loading={loggingOut}
          loadingLabel="Logging out…"
          onClick={() => {
            setLoggingOut(true);
            void signOut().then(() => navigate('/login?reason=signed_out', { replace: true }));
          }}
        >
          Log Out
        </Button>
      </div>
    </div>
  );
}

function NotificationSettings() {
  const [preferences, setPreferences] = useState([true, true, true, true]);
  const labels = [
    'New Punch Item Assignments',
    'Punch Item Status Updates',
    'Upcoming Due Dates',
    'Project Activity Updates',
  ];
  return (
    <div className="settings-form">
      <div>
        <h2 className="t-h2">Notifications</h2>
        <p className="t-meta mt-2 text-graphite">Choose the updates you would like to receive.</p>
      </div>
      <p className="settings-notice">
        Temporary preferences only. These choices are not saved and do not change notification
        delivery yet.
      </p>
      <div className="divide-y divide-rule">
        {labels.map((label, index) => (
          <div key={label} className="flex items-center justify-between gap-4 py-5">
            <div>
              <p id={`preference-${index}`} className="t-strong">
                {label}
              </p>
              <p aria-hidden className="t-meta mt-1 text-graphite">
                {preferences[index] ? 'Enabled' : 'Disabled'}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-labelledby={`preference-${index}`}
              aria-checked={preferences[index]}
              className="settings-switch"
              onClick={() =>
                setPreferences((previous) =>
                  previous.map((value, i) => (index === i ? !value : value)),
                )
              }
            >
              <span aria-hidden />
            </button>
          </div>
        ))}
      </div>
      <p role="status" className="t-meta text-graphite">
        {preferences.filter(Boolean).length} of 4 categories enabled in this preview.
      </p>
    </div>
  );
}

function AppearanceSettings() {
  const { appearance, setAppearance, storageFailed } = useAppearance();
  return (
    <div className="settings-form">
      <div>
        <h2 className="t-h2">Appearance</h2>
        <p className="t-meta mt-2 text-graphite">Choose how PunchList looks on this device.</p>
      </div>
      <fieldset className="grid gap-3">
        <legend className="t-strong mb-4">Color theme</legend>
        {[
          {
            value: 'light',
            label: 'Light Mode',
            description: 'A bright workspace with clear, subtle borders.',
          },
          {
            value: 'dark',
            label: 'Dark Mode',
            description: 'A darker workspace for low-light environments.',
          },
          {
            value: 'system',
            label: 'System Default',
            description: 'Follow the light or dark setting on your device.',
          },
        ].map((option) => (
          <label key={option.value} className="settings-theme-option">
            <input
              type="radio"
              name="appearance"
              value={option.value}
              checked={appearance === option.value}
              onChange={() => setAppearance(option.value as 'light' | 'dark' | 'system')}
            />
            <span>
              <span className="t-strong block">{option.label}</span>
              <span className="t-meta mt-1 block text-graphite">{option.description}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <p role="status" className="t-meta text-graphite">
        {storageFailed
          ? 'Theme applied for this session. Browser storage is unavailable, so it could not be remembered.'
          : 'Changes apply immediately and are remembered on this device.'}
      </p>
    </div>
  );
}

export function SettingsPage() {
  const [section, setSection] = useState<(typeof sections)[number]['id']>('profile');
  return (
    <div className="mx-auto max-w-[1200px] px-4 py-6 sm:px-6 sm:py-8">
      <PageHeader title="Settings" />
      <p className="t-body -mt-3 mb-7 text-graphite">Manage your account and preferences.</p>
      <div className="settings-layout">
        <nav aria-label="Settings sections" className="settings-navigation">
          {sections.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              aria-pressed={section === id}
              aria-controls={`settings-${id}`}
              onClick={() => setSection(id)}
              className={`sidebar-link ${section === id ? 'is-active' : ''}`}
            >
              <Icon size={21} aria-hidden />
              {label}
            </button>
          ))}
        </nav>
        <div className="settings-panel">
          <section
            id="settings-profile"
            aria-label="My Profile settings"
            hidden={section !== 'profile'}
          >
            <ProfileSettings />
          </section>
          <section
            id="settings-security"
            aria-label="Security settings"
            hidden={section !== 'security'}
          >
            {section === 'security' && <SecuritySettings />}
          </section>
          <section
            id="settings-notifications"
            aria-label="Notification preferences"
            hidden={section !== 'notifications'}
          >
            <NotificationSettings />
          </section>
          <section
            id="settings-appearance"
            aria-label="Appearance settings"
            hidden={section !== 'appearance'}
          >
            <AppearanceSettings />
          </section>
        </div>
      </div>
    </div>
  );
}
