/* The stylesheets first, in the order their rules build on each other: the page's own rules override the stand's. */
import '../v2.css';
import '@/components/home/stand/stand.css';
import '@/components/home/how-it-works/how-it-works.css';
import '@/components/home/how-it-works/cinematic.css';
import { PageJsonLd } from '@/components/site/PageJsonLd';
import Link from 'next/link';
import type { Metadata } from 'next';
import { HowItWorksFilm, HowItWorksRecords } from '@/components/home/how-it-works/HowItWorksFilm';
import { heldNote } from '@/components/home/how-it-works/omitted';
import { RUN_IDS, type HowItWorksData } from '@/components/home/how-it-works/types';
import runs from '@/components/home/how-it-works/runs.json';
import { SiteFooter } from '@/components/SiteFooter';
import { SITE } from '@/lib/site';

const TITLE = 'How it works — AgentFootprint';
const DESCRIPTION =
  'One question, five recorded runs. The framework writes the record, the model writes the answer, and the check reads only the record.';

const data = runs as unknown as HowItWorksData;
const held = Object.fromEntries(RUN_IDS.map((id) => [id, heldNote(data.runs[id])])) as Record<(typeof RUN_IDS)[number], string>;
const codeHref = `${SITE.repo}/blob/main/docs-next/scripts/how-it-works/record.mts`;

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: `${SITE.url}/how-it-works/` },
  openGraph: {
    type: 'website',
    url: `${SITE.url}/how-it-works/`,
    siteName: SITE.name,
    title: TITLE,
    description: DESCRIPTION,
    images: [{ url: SITE.ogImage, width: 1200, height: 630, alt: TITLE }],
  },
  twitter: {
    card: 'summary_large_image',
    site: SITE.twitter,
    creator: SITE.twitter,
    title: TITLE,
    description: DESCRIPTION,
    images: [SITE.ogImage],
  },
};

export default function HowItWorksPage() {
  return (
    <div className="v2-home hw-page">
      <PageJsonLd name="How it works" path="/how-it-works/" description={DESCRIPTION} />
      {/* Tells the CSS a script ran, so the hero holds its place until the film boots. */}
      {/* eslint-disable-next-line react/no-danger */}
      <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('sf-js')" }} />
      <HowItWorksFilm runs={data.runs} question={data.question} />
      <HowItWorksRecords data={data} held={held} codeHref={codeHref} />
      <nav className="hs-next" aria-label="Where to go next">
        <div className="sc-links">
          <Link className="v2-button v2-button-primary" href="/how-it-stands" prefetch={false}>
            Where claims get compared: how it stands <span aria-hidden="true">→</span>
          </Link>
          <Link className="v2-button v2-button-quiet" href="/how-we-debug" prefetch={false}>
            When an answer is wrong: how we debug <span aria-hidden="true">→</span>
          </Link>
          <Link className="v2-button v2-button-quiet" href="/docs" prefetch={false}>
            Docs <span aria-hidden="true">→</span>
          </Link>
        </div>
      </nav>
      <SiteFooter />
    </div>
  );
}
