import Link from "next/link";
import "./legal.css";
import { LEGAL_DOCS, PLACEHOLDERS, type LegalDoc } from "./content";

/** Shared layout for the public legal pages. Wording lives in ./content.ts. */
export function LegalPage({ doc }: { doc: LegalDoc }) {
  const others = LEGAL_DOCS.filter((d) => d.slug !== doc.slug);
  return (
    <article className="wrap lg">
      <div className="lg-in">
        <h1 className="h-display lg-title">{doc.title}</h1>
        <p className="lg-meta">Last updated: {doc.updated ?? PLACEHOLDERS.effectiveDate}</p>
        <p className="lg-intro">{doc.intro}</p>
        <nav className="lg-toc" aria-label="On this page">
          {doc.sections.map((s) => (
            <a key={s.id} href={`#${s.id}`}>
              {s.h}
            </a>
          ))}
        </nav>
        {doc.sections.map((s) => (
          <section key={s.id} id={s.id} className="lg-sec">
            <h2>{s.h}</h2>
            {s.blocks.map((b, i) =>
              "p" in b ? (
                <p key={i}>
                  {b.p}
                  {b.link ? (
                    <>
                      {" "}
                      <Link href={b.link.href} className="text-link">
                        {b.link.label}
                      </Link>
                      .
                    </>
                  ) : null}
                </p>
              ) : (
                <ul key={i}>
                  {b.ul.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              ),
            )}
          </section>
        ))}
        <p className="lg-more">
          {others.map((d) => (
            <Link key={d.slug} href={`/${d.slug}`}>
              {d.title}
            </Link>
          ))}
          <Link href="/">Back to ENQOR</Link>
        </p>
      </div>
    </article>
  );
}

export function legalMetadata(doc: LegalDoc) {
  return { title: { absolute: `${doc.title} · ENQOR` }, description: doc.description, alternates: { canonical: `/${doc.slug}` } };
}
