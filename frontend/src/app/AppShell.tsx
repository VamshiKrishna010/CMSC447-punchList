import { Outlet } from 'react-router-dom';
import { TopBar } from '../features/shell/TopBar';
export function AppShell() {
  return (
    <>
      <TopBar />
      <main id="main" tabIndex={-1}>
        <Outlet />
      </main>
    </>
  );
}
