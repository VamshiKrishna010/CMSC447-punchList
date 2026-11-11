import { PageHeader } from '../../components/PageHeader';
import { EmptyState } from '../../components/EmptyState';
import { Button } from '../../components/Button';
export function PlaceholderPage({ title, description }: { title: string; description: string }) {
  return (
    <div className="mx-auto max-w-[1360px] px-4 pt-5 pb-10 sm:px-6 sm:pt-7">
      <PageHeader title={title} />
      <section className="rounded-tile border border-rule bg-paper">
        <EmptyState
          title={title}
          description={description}
          action={<Button to="/">Back to your projects</Button>}
        />
      </section>
    </div>
  );
}
