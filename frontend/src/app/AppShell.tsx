import { Outlet } from 'react-router-dom';
import { TopBar } from '../features/shell/TopBar';

export function AppShell() {
  return (
    <div className="application-shell">
      <div className="application-body">
        <TopBar />
        <main id="main" tabIndex={-1}>
          <Outlet />
        </main>
      </div>
    </div>
  );
}
