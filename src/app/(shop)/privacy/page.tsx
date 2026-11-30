import type { Metadata } from "next";
import { translations } from "@/lib/i18n";
import { getLocale, getT } from "@/lib/i18n-server";
import { sellerName } from "@/lib/information-copy";
import { pageSeo, resolveSeo } from "@/lib/seo";
import { getStorefrontContent } from "@/lib/site-settings";

export async function generateMetadata(): Promise<Metadata> {
  const [locale, content] = await Promise.all([getLocale(), getStorefrontContent()]);
  const { title, metaDescription } = translations[locale].pages.privacy;
  return pageSeo({
    seo: resolveSeo(content, locale), path: "/privacy", locale,
    title, description: metaDescription, alternateLocale: locale === "ua" ? "en_US" : "uk_UA",
  });
}

export default async function PrivacyPage() {
  const { pages: { privacy } } = await getT();
  return <article className="sf-shell sf-information sf-policy">
    <header className="sf-policy-header">
      <h1>{privacy.title}</h1>
      <p><strong>{privacy.controllerLabel}</strong> <span lang="uk">{sellerName}</span></p>
    </header>
    {privacy.sections.map(({ title, paragraphs }) => <section key={title}>
      <h2>{title}</h2>
      {paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
    </section>)}
    <a href="https://www.ombudsman.gov.ua/news_details/algoritm-dij-yakshcho-porusheni-vashi-prava-u-sferi-zahistu-personalnih-danih">{privacy.rightsLink}</a>
  </article>;
}
