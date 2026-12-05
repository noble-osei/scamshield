export default function Home() {
  return (
    <main className="hero-glow">
      <section className="mx-auto flex min-h-[80vh] max-w-content flex-col justify-center px-(--gutter) pb-24 pt-[calc(var(--nav-h)+96px)]">
        <p className="mb-6 text-small font-medium uppercase tracking-[0.08em] text-text-muted">
          AI scam checker · free
        </p>
        <h1 className="max-w-[15ch] font-serif text-display">
          Know a scam <em>before</em> it costs you.
        </h1>
        <p className="mt-6 max-w-[56ch] text-body text-text-muted">
          Paste a message, link or screenshot. ScamShield shows you the red flags, explains them,
          and tells you what to do next.
        </p>
      </section>
    </main>
  );
}
