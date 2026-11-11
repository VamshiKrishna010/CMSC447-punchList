export function ProjectThumbnail({ url, archived }: { url: string | null; archived: boolean }) {
  return (
    <div className="relative h-24 shrink-0 border-b-2 border-ink bg-hover sm:h-30">
      {url ? (
        <img
          src={url}
          alt=""
          className={`h-full w-full object-cover ${archived ? 'opacity-40' : 'opacity-80'}`}
        />
      ) : (
        <div className="drawing-hatch flex h-full items-center justify-center">
          <span className="t-meta bg-paper px-2 text-graphite">No drawings yet</span>
        </div>
      )}
      {archived && (
        <span className="t-label absolute top-3 left-3 inline-flex h-6 items-center rounded-full border border-ink bg-paper px-2.5 text-ink">
          Archived, read only
        </span>
      )}
    </div>
  );
}
