import { Link } from "react-router-dom";

/** Placeholder for the screens built next (Swap, Onboarding, My pension, The fund). */
export function Soon({ title }: { title: string }) {
  return (
    <div className="mx-auto flex max-w-[1200px] flex-col gap-4 px-5 py-24 md:px-8">
      <h1 className="m-0 font-display text-5xl font-black text-bright">{title}</h1>
      <p className="m-0 text-muted">This screen is being built. Mockups are ready; the live version comes next.</p>
      <Link to="/">← Home</Link>
    </div>
  );
}
