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
import { NotFoundPage } from '../features/placeholders/NotFoundPage';
import { SettingsPage } from '../features/settings/SettingsPage';
import { DrawingViewerPage } from '../features/drawings/DrawingViewer';
import { AllItemsPage } from '../features/items/AllItemsPage';
import {
  ProjectsPage,
  AssignmentsPage,
  NotificationsPage,
  ProjectPage,
  ProjectItemPage,
  NewProjectPage,
} from '../features/dashboard/WorkspacePages';

function Page({ title, children }: { title: string; children: ReactNode }) {
  useEffect(() => {
    document.title = `${title} | PunchList`;
  }, [title]);
  return children;
}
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
            path="/projects/:projectId/drawings/:drawingId"
            element={
              <Page title="Drawing viewer">
                <DrawingViewerPage />
              </Page>
            }
          />
          <Route
            path="/projects/new"
            element={
              <Page title="New project">
                <NewProjectPage />
              </Page>
            }
          />
          <Route
            path="/projects/:projectId/my-items"
            element={
              <Page title="My Assigned Items">
                <ProjectPage section="My Assigned Items" />
              </Page>
            }
          />
          <Route
            path="/projects/:projectId/items/:itemId"
            element={
              <Page title="Punch item">
                <ProjectItemPage />
              </Page>
            }
          />
          <Route
            path="/account"
            element={
              <Page title="Settings">
                <SettingsPage />
              </Page>
            }
          />
          <Route
            path="/projects"
            element={
              <Page title="My Projects">
                <ProjectsPage />
              </Page>
            }
          />
          <Route
            path="/items"
            element={
              <Page title="Punch Items">
                <AllItemsPage />
              </Page>
            }
          />
          <Route
            path="/my-items"
            element={
              <Page title="My Assignments">
                <AssignmentsPage />
              </Page>
            }
          />
          <Route
            path="/notifications"
            element={
              <Page title="Notifications">
                <NotificationsPage />
              </Page>
            }
          />
          <Route
            path="/projects/:projectId"
            element={
              <Page title="Project Overview">
                <ProjectPage />
              </Page>
            }
          />
          {[
            [
              'items',
              'Punch Items',
              'Project-wide search, filtering, and status tracking will be available here.',
            ],
            [
              'drawings',
              'Drawings & Pins',
              'Drawing viewing and location pins will be available here.',
            ],
            ['members', 'Project Members', 'Project membership and roles will be available here.'],
            ['reports', 'Reports', 'Project reports and PDF export will be available here.'],
            [
              'settings',
              'Project Settings',
              'Project details and permissions will be available here.',
            ],
          ].map(([path, title, description]) => (
            <Route
              key={path}
              path={`/projects/:projectId/${path}`}
              element={
                <Page title={title}>
                  <ProjectPage section={title} description={description} />
                </Page>
              }
            />
          ))}
          <Route
            index
            element={
              <Page title="Dashboard">
                <DashboardPage />
              </Page>
            }
          />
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
