import { Outlet } from 'react-router-dom';
import { TopBar } from '../features/shell/TopBar';
import { Sidebar } from '../features/shell/Sidebar';
export function AppShell() {
  return (
    <div className="application-shell">
      <aside className="desktop-sidebar">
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
