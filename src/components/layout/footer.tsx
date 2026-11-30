"use client";

import Image from "next/image";
import Link from "next/link";
import { useLangStore } from "@/store/lang-store";
import type { CategoryTreeNode } from "@/lib/categories";
import { getCategoryName } from "@/lib/category-name";
import { resolveSocialLinks, type StorefrontContent } from "@/lib/site-content";
import { SocialIcon } from "@/components/layout/social-icon";
import { brandName, storefrontLogo } from "@/lib/seo-config";

export function Footer({ categories, content }: { categories: CategoryTreeNode[]; content: StorefrontContent }) {
  const { locale, t } = useLangStore();
  const socials = resolveSocialLinks(content);
  return (
    <footer className="sf-shell sf-footer">
      <div className="sf-footer-brand">
        <Link href="/" className="sf-brand" aria-label={t.nav.home}>
          <Image {...storefrontLogo} sizes="(max-width: 680px) 38px, 110px" alt={brandName} />
        </Link>
        <p>{t.footer.description}</p>
      </div>
      <nav aria-label={t.footer.catalogLabel}>
        <h2>{t.footer.shop}</h2>
        {categories.map((category) => (
          <Link key={category.id} href={`/catalog?category=${encodeURIComponent(category.slug)}`}>{getCategoryName(category, locale)}</Link>
        ))}
      </nav>
      <nav className="sf-footer-customers" aria-label={t.footer.customers}>
        <h2>{t.footer.customers}</h2>
        <Link href="/account" prefetch={false}>{t.footer.account}</Link>
        <Link href="/about">{t.footer.about}</Link>
        <Link href="/delivery-payment">{t.pages.deliveryPayment.title}</Link>
        <Link href="/privacy">{t.pages.privacy.title}</Link>
      </nav>
      {socials.length > 0 && <div className="sf-footer-social">
        <h2>{t.footer.follow}</h2>
        <div className="sf-social-icons">
          {socials.map(({ network, url }) => <a key={network} href={url} aria-label={t.footer.social[network]} target="_blank" rel="noopener noreferrer"><SocialIcon network={network} /></a>)}
        </div>
      </div>}
      <small>© {new Date().getFullYear()} {brandName}. {t.footer.rights}</small>
    </footer>
  );
}
