import type { Metadata } from "next";
import { Clock, CreditCard, HeartHandshake, PackageCheck, Truck } from "lucide-react";
import { SocialIcon } from "@/components/layout/social-icon";
import { getLocale, getT } from "@/lib/i18n-server";
import { isOnlinePaymentAvailable } from "@/lib/payments/online-payment";
import { translations } from "@/lib/i18n";
import { sellerName } from "@/lib/information-copy";
import { resolveSocialLinks } from "@/lib/site-content";
import { getStorefrontContent } from "@/lib/site-settings";
import { pageSeo, resolveSeo } from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  const [locale, content] = await Promise.all([getLocale(), getStorefrontContent()]);
  const page = translations[locale].pages.deliveryPayment;
  return pageSeo({
    seo: resolveSeo(content, locale), path: "/delivery-payment", locale,
    title: page.title, description: page.metaDescription, alternateLocale: locale === "ua" ? "en_US" : "uk_UA",
  });
}

export default async function DeliveryPaymentPage() {
  const [t, content] = await Promise.all([getT(), getStorefrontContent()]);
  const { checkoutManufacturing, pages: { deliveryPayment: page } } = t;
  const onlineCard = isOnlinePaymentAvailable();
  const socials = resolveSocialLinks(content).filter(({ network }) => network !== "tiktok");

  return <article className="sf-shell sf-information sf-policy">
    <header className="sf-policy-header">
      <h1>{page.title}</h1>
      <p>{page.subtitle}</p>
    </header>
    <div className="sf-policy-summary">
      <section className="sf-policy-summary-payment" aria-labelledby="payment-heading">
        <h2 id="payment-heading"><CreditCard aria-hidden="true" />{page.paymentTitle}</h2>
        <p>{onlineCard ? page.cardAndCod : page.cod}</p>
        {onlineCard && <p>{page.card}</p>}
        <p>{page.codFee}</p>
      </section>
      <section className="sf-policy-summary-production" aria-labelledby="manufacturing-heading">
        <h2 id="manufacturing-heading"><HeartHandshake aria-hidden="true" />{page.manufacturingTitle}</h2>
        <p>{page.manufacturingIntro}</p>
        <p className="sf-policy-timing"><Clock aria-hidden="true" /><span>{page.manufacturingLead}<strong>{checkoutManufacturing.leadEmphasis}</strong>.</span></p>
        <p>{page.manufacturingTransit}</p>
        <p>{checkoutManufacturing.thanks}</p>
      </section>
      <section className="sf-policy-summary-delivery" aria-labelledby="delivery-heading">
        <h2 id="delivery-heading"><Truck aria-hidden="true" />{page.deliveryTitle}</h2>
        <p>{page.delivery}</p>
        <p>{page.deliveryOptions}</p>
        <ul><li>{page.branchDelivery}</li><li>{page.lockerDelivery}</li></ul>
        <p>{page.cost}</p>
        <a href="https://novaposhta.ua/shipping-cost/">{page.carrierLink}</a>
      </section>
    </div>
    <section aria-labelledby="order-heading">
      <h2 id="order-heading">{page.orderTitle}</h2>
      <p><strong>{page.sellerLabel}</strong> <span lang="uk">{sellerName}</span></p>
      {page.order.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
      <a href="https://consumer.dpss.gov.ua/">{page.complaintLink}</a>
    </section>
    <section aria-labelledby="returns-heading">
      <h2 id="returns-heading">{page.returnsTitle}</h2>
      {page.returns.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
    </section>
    <section aria-labelledby="return-procedure-heading">
      <h2 id="return-procedure-heading">{page.procedureTitle}</h2>
      <ol className="sf-return-steps">
        {page.procedure.map((step) => <li key={step}>{step}</li>)}
      </ol>
      <p className="sf-policy-note">{page.procedureNote}</p>
    </section>
    <div className="sf-return-contact">
      <section aria-labelledby="return-details-heading">
        <h2 id="return-details-heading"><PackageCheck aria-hidden="true" />{page.addressTitle}</h2>
        <dl className="sf-return-details">
          {page.returnDetails.map(([label, value]) =>
            <div key={label}><dt>{label}</dt><dd lang={value === sellerName ? "uk" : undefined}>{value}</dd></div>)}
        </dl>
        <p className="sf-policy-note">{page.addressNote}</p>
      </section>
      {socials.length > 0 && <section className="sf-policy-contact" aria-labelledby="return-contact-heading">
        <h2 id="return-contact-heading">{page.contactTitle}</h2>
        <div className="sf-policy-contact-links">
          {socials.map(({ network, url }) => <a key={network} href={url} target="_blank" rel="noopener noreferrer">
            <span className="sf-policy-contact-icon"><SocialIcon network={network} /></span>
            <span>{t.footer.social[network]}</span>
            <span className="sr-only"> ({t.pages.opensInNewTab})</span>
          </a>)}
        </div>
      </section>}
    </div>
  </article>;
}
