import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { Route, Routes } from 'react-router-dom';
import { RequireAuth, PublicAuth } from './RequireAuth';
import { AppShell } from './AppShell';
import { LoginPage } from '../features/auth/LoginPage';
import { ForgotPasswordPage } from '../features/auth/ForgotPasswordPage';
import { ResetPasswordPage } from '../features/auth/ResetPasswordPage';
import { SetPasswordPage } from '../features/auth/SetPasswordPage';
import { DashboardPage } from '../features/dashboard/DashboardPage';
import { PlaceholderPage } from '../features/placeholders/PlaceholderPage';
import { NotFoundPage } from '../features/placeholders/NotFoundPage';

function Page({ title, children }: { title: string; children: ReactNode }) {
  useEffect(() => {
    document.title = `${title} | PunchList`;
  }, [title]);
  return children;
}
const placeholders = [
  [
    '/my-items',
    'My items',
    'Every item assigned to you, across all projects, will be listed here.',
  ],
  ['/projects/new', 'New project', 'Project setup will be added in a later sprint.'],
  [
    '/projects/:projectId',
    'Project',
    'Drawings and punch items for this project will appear here.',
  ],
  [
    '/projects/:projectId/items/:itemId',
    'Punch item',
    'Item details, photos, comments, and history will appear here.',
  ],
  ['/account', 'Manage account', 'Name and password settings will appear here.'],
] as const;
export function AppRoutes() {
  return (
    <Routes>
      <Route element={<PublicAuth />}>
        <Route
          path="/login"
          element={
            <Page title="Sign in">
              <LoginPage />
            </Page>
          }
        />
        <Route
          path="/forgot-password"
          element={
            <Page title="Forgot password">
              <ForgotPasswordPage />
            </Page>
          }
        />
        <Route
          path="/reset-password"
          element={
            <Page title="Reset password">
              <ResetPasswordPage />
            </Page>
          }
        />
        <Route
          path="/set-password"
          element={
            <Page title="Set password">
              <SetPasswordPage />
            </Page>
          }
        />
      </Route>
      <Route element={<RequireAuth />}>
        <Route element={<AppShell />}>
          <Route
            index
            element={
              <Page title="Dashboard">
                <DashboardPage />
              </Page>
            }
          />
          {placeholders.map(([path, title, description]) => (
            <Route
              key={path}
              path={path}
              element={
                <Page title={title}>
                  <PlaceholderPage title={title} description={description} />
                </Page>
              }
            />
          ))}
        </Route>
      </Route>
      <Route
        path="*"
        element={
          <Page title="Not found">
            <NotFoundPage />
          </Page>
        }
      />
    </Routes>
  );
}
