export function PanelHead({ id, title, aside }: { id: string; title: string; aside?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line px-5 py-4">
      <h2 id={id} className="h2">
        {title}
      </h2>
      {aside}
    </div>
  );
}
