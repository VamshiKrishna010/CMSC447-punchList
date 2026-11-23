import { Outlet } from 'react-router-dom';
import { TopBar } from '../features/shell/TopBar';
import { Sidebar } from '../features/shell/Sidebar';
import '../features/projects/projects.css';

export function AppShell() {
  return (
    <div className="application-shell">
      <aside className="desktop-sidebar" aria-label="Workspace sidebar">
        <Sidebar />
      </aside>
      <div className="application-body">
        <TopBar />
        <main id="main" tabIndex={-1}>
          <Outlet />
        </main>
      </div>
    </div>
  );
}
