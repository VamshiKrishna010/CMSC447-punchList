import { useAuth } from '../auth/AuthContext';
import { TopBar } from '../shell/TopBar';
import { Button } from '../../components/Button';
export function NotFoundPage() {
  const { user } = useAuth();
  return (
    <>
      {user && <TopBar />}
      <main id="main" className="mx-auto max-w-[1360px] px-4 py-10 sm:px-6">
        <h1 className="t-h1 mb-6">This page doesn't exist.</h1>
        <Button to="/">Go to your projects</Button>
      </main>
    </>
  );
}
