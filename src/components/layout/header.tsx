"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Check, ShoppingBag, X, Menu, UserRound } from "lucide-react";
import { useCartStore } from "@/store/cart-store";
import { useLangStore } from "@/store/lang-store";
import { LangSwitcher } from "@/components/layout/lang-switcher";
import { CategoryNav } from "@/components/layout/category-nav";
import type { CategoryTreeNode } from "@/lib/categories";
import { getCategoryName } from "@/lib/category-name";
import { useCustomerPresence, useInitialCartPending } from "@/components/product/favorite-button";
import { brandName, storefrontLogo } from "@/lib/seo-config";

export function Header({ categories }: { categories: CategoryTreeNode[] }) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  // Derive the badge from React's store snapshot during hydration.
  const count = useCartStore(({ items }) => items.reduce((total, item) => total + item.quantity, 0));
  const initialCartPending = useInitialCartPending();
  const cartStatus = useCartStore((cart) => cart.syncStatus);
  const loadingCart = initialCartPending || cartStatus === "loading" || cartStatus === "error";
  const openCart = useCartStore((s) => s.openCart);
  const { locale, t } = useLangStore();
  const isHome = pathname === "/";
  const isAccount = pathname === "/account" || pathname.startsWith("/account/");
  const isInformationPage = pathname === "/about" || pathname === "/delivery-payment" || pathname === "/privacy";
  const signedIn = useCustomerPresence();
  const accountLabel = signedIn === false ? t.account.signIn : t.account.title;

  return (
    <>
      <a href="#main-content" className="sf-skip">{t.nav.skip}</a>
      <header className={`sf-shell ${isHome ? "sf-home-controls" : "sf-header"}${isAccount ? " sf-header--account" : ""}`} onKeyDown={(event) => {
        if (event.key === "Escape" && mobileOpen) {
          setMobileOpen(false);
          document.getElementById("store-menu-toggle")?.focus();
        }
      }}>
        {!isHome && <><Link href="/" className="sf-brand" aria-label={t.nav.home}>
          <Image {...storefrontLogo} sizes="(max-width: 680px) 38px, 50px" alt={brandName} />
        </Link>
        <Link href="/catalog" className="sf-header-link">{t.nav.catalog}</Link></>}
        <div className="sf-controls">
          <LangSwitcher />
          <Link href="/account" className={`sf-icon-button${isAccount ? " sf-account-entry--active" : ""}`} prefetch={false} aria-label={accountLabel} title={accountLabel}>
            <UserRound size={21} aria-hidden="true" />
            {signedIn && <span className="sf-account-entry-state" aria-hidden="true"><Check size={11} strokeWidth={3} /></span>}
          </Link>
          <button type="button" onClick={openCart} className="sf-icon-button" aria-label={loadingCart ? t.nav.openCart : `${t.nav.openCart} (${count})`}
            aria-busy={loadingCart} data-cart-state={initialCartPending ? "loading" : cartStatus}>
            <ShoppingBag size={21} aria-hidden="true" />
            {!loadingCart && <span className="sf-cart-count" aria-hidden="true">{count}</span>}
          </button>
          {!isHome && !isAccount && <button id="store-menu-toggle" type="button" className="sf-icon-button sf-mobile-menu" onClick={() => setMobileOpen(!mobileOpen)} aria-label={mobileOpen ? t.nav.closeMenu : t.nav.menu} aria-expanded={mobileOpen} aria-controls="store-mobile-nav">
            {mobileOpen ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}
          </button>}
        </div>
        {!isHome && !isAccount && mobileOpen && (
          <nav id="store-mobile-nav" className="sf-mobile-links" aria-label={t.nav.categories}>
            <Link href="/catalog" onClick={() => setMobileOpen(false)}>{t.nav.catalog}</Link>
            {categories.map((category) => (
              <div key={category.id}>
                <Link href={`/catalog?category=${encodeURIComponent(category.slug)}`} onClick={() => setMobileOpen(false)}>{getCategoryName(category, locale)}</Link>
                {category.children.map((child) => (
                  <Link className="sf-child-link" key={child.id} href={`/catalog?category=${encodeURIComponent(child.slug)}`} onClick={() => setMobileOpen(false)}>{getCategoryName(child, locale)}</Link>
                ))}
              </div>
            ))}
          </nav>
        )}
      </header>
      {!isHome && !isAccount && !isInformationPage && pathname !== "/catalog" && <CategoryNav categories={categories} />}
    </>
  );
}
