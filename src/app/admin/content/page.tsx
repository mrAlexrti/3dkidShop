export const dynamic = "force-dynamic";

import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/actions/require-admin";
import { updateSiteContent } from "@/lib/actions/categories";
import { AdminForm, AdminFieldError, AdminSaveButton } from "@/components/admin/admin-form";
import { AboutContentFields } from "@/components/admin/about-content-fields";
import { ABOUT_CONTENT_KEYS, ACCOUNT_ILLUSTRATIONS } from "@/lib/site-content";
import { MediaUrlField } from "@/components/admin/media-url-field";
import { SeoContentFields } from "@/components/admin/seo-content-fields";
import { ShipmentOriginSettings } from "@/components/admin/shipment-origin-settings";
import { readShipmentPreferences } from "@/lib/np-origin-settings";
import { getLocale } from "@/lib/i18n-server";
import { translations } from "@/lib/i18n";
import { FONT_THEMES, resolveFontTheme } from "@/lib/fonts";
import { SITE_FONT_KEY } from "@/lib/site-settings";
import { heroAssets } from "@/lib/hero-assets";
import { updateNotificationSettings } from "@/lib/actions/notification-settings";
import { getNotificationSettings } from "@/lib/notifications/settings";
import { CONFIGURABLE_EVENTS } from "@/lib/notifications/events";
import { FAVICON_KEY, faviconRevision } from "@/lib/favicon-config";
import { blobUploadsConfigured } from "@/lib/media-upload-server";

export default async function AdminContentPage() {
  await requireAdmin();
  const locale = await getLocale();
  const t = translations[locale];
  const tc = t.admin.content;
  const notificationSettings = await getNotificationSettings();

  const content = await prisma.siteContent.findMany();
  const map = Object.fromEntries(content.map((c) => [c.key, c.value]));
  // Only public About copy belongs in client editor props, never the private ledger.
  const aboutContent = Object.fromEntries(content.filter((row) => ABOUT_CONTENT_KEYS.includes(row.key)).map((row) => [row.key, row.value]));
  const currentFont = resolveFontTheme(map[SITE_FONT_KEY]);

  const inputClass =
    "w-full rounded-xl border border-ink/10 bg-white px-4 py-2.5 text-sm outline-none focus:border-pink-400";

  return (
    <div>
      <h1 className="font-display text-3xl">{tc.title}</h1>
      <p className="mt-2 text-ink/60">{tc.subtitle}</p>

      <AdminForm action={updateSiteContent} className="glass mt-6 max-w-3xl space-y-8 rounded-xl2 p-4 shadow-soft sm:p-6">
        <SeoContentFields favicon={faviconRevision(map[FAVICON_KEY])} faviconUploadsAvailable={blobUploadsConfigured()} content={{
          seo_home_title_ua: map.seo_home_title_ua, seo_home_title_en: map.seo_home_title_en,
          seo_home_description_ua: map.seo_home_description_ua, seo_home_description_en: map.seo_home_description_en,
          seo_site_name: map.seo_site_name, seo_social_image: map.seo_social_image,
        }} />
        <fieldset className="space-y-4">
          <legend className="mb-4 text-lg font-semibold">{tc.heroText}</legend>
          {(["ua", "en"] as const).map((locale) => (
            <div key={locale} className="space-y-4">
              <div>
                <label htmlFor={`hero_title_${locale}`} className="mb-1 block text-sm font-medium">{tc.heroTitle} ({locale.toUpperCase()})</label>
                <input id={`hero_title_${locale}`} name={`hero_title_${locale}`} defaultValue={map[`hero_title_${locale}`]} maxLength={500}
                  placeholder={translations[locale].home.hero.title} className={inputClass} />
                <AdminFieldError name={`hero_title_${locale}`} />
              </div>
              <div>
                <label htmlFor={`hero_subtitle_${locale}`} className="mb-1 block text-sm font-medium">{tc.heroSubtitle} ({locale.toUpperCase()})</label>
                <textarea id={`hero_subtitle_${locale}`} name={`hero_subtitle_${locale}`} defaultValue={map[`hero_subtitle_${locale}`]} maxLength={2000} rows={2} className={inputClass} />
                <AdminFieldError name={`hero_subtitle_${locale}`} />
              </div>
            </div>
          ))}
          <p className="text-xs text-ink/60">{tc.heroTextHint}</p>
        </fieldset>
        <fieldset className="space-y-5">
          <legend className="mb-4 text-lg font-semibold">{tc.heroImages}</legend>
          {heroAssets.map((asset, index) => <MediaUrlField key={asset.key} name={asset.key} label={`${tc.heroImage} ${index + 1}`}
            help={t.admin.media.imageHelp} defaultValue={map[asset.key]} fallback={asset.src} uploadEnabled />)}
        </fieldset>
        <fieldset className="space-y-5" id="account-illustrations">
          <legend className="mb-4 text-lg font-semibold">{tc.accountImages.title}</legend>
          {(["account_auth_image", "account_welcome_image"] as const).map((key) => (
            <MediaUrlField key={key} name={key} label={tc.accountImages[key].label}
              help={`${tc.accountImages[key].help} ${t.admin.media.imageHelp}`}
              defaultValue={map[key]} fallback={ACCOUNT_ILLUSTRATIONS[key]} resetLabel={tc.accountImages.reset} uploadEnabled />
          ))}
        </fieldset>
        <AboutContentFields content={aboutContent} />
        <fieldset className="space-y-4">
          <legend className="mb-4 text-lg font-semibold">{tc.socials}</legend>
          {(["instagram", "telegram", "tiktok", "youtube"] as const).map((network) => (
            <div key={network}>
              <label htmlFor={`social_${network}`} className="mb-1 block text-sm font-medium">{tc.socialUrl.replace("{network}", t.footer.social[network])}</label>
              <input id={`social_${network}`} name={`social_${network}`} type="url" pattern="https?://.*" defaultValue={map[`social_${network}`]} placeholder="https://…" className={inputClass} />
              <AdminFieldError name={`social_${network}`} />
            </div>
          ))}
          <p className="text-xs text-ink/60">{tc.socialHint}</p>
        </fieldset>
        <div>
          <label htmlFor={SITE_FONT_KEY} className="mb-1 block text-sm font-medium">{tc.font}</label>
          <select id={SITE_FONT_KEY} name={SITE_FONT_KEY} defaultValue={currentFont} className={inputClass}>
            {Object.entries(FONT_THEMES).map(([id, theme]) => (
              <option key={id} value={id}>
                {theme.label}
              </option>
            ))}
          </select>
          <AdminFieldError name={SITE_FONT_KEY} />
          <p className="mt-1 text-xs text-ink/40">{tc.fontHint}</p>
        </div>
        <AdminSaveButton>{tc.save}</AdminSaveButton>
      </AdminForm>
      <ShipmentOriginSettings locale={locale} preferences={readShipmentPreferences(content)} />
      <AdminForm action={updateNotificationSettings} className="glass mt-6 max-w-3xl space-y-6 rounded-xl2 p-4 shadow-soft sm:p-6">
        <h2 className="font-display text-xl">{t.notifications.title}</h2>
        <p className="text-sm text-ink/60">{t.notifications.description}</p>
        <div className="grid gap-6 sm:grid-cols-2">
          {(["telegram", "email"] as const).map((channel) => <fieldset key={channel} className="space-y-3">
            <legend className="mb-3 font-semibold">{t.notifications[channel]}</legend>
            {CONFIGURABLE_EVENTS.map((event) => <label key={event} className="flex items-start gap-3 text-sm">
              <input type="checkbox" name={`${channel}.${event}`} defaultChecked={notificationSettings[channel][event]} className="mt-1 accent-pink-500" />
              {t.notifications.events[event]}
            </label>)}
          </fieldset>)}
        </div>
        <AdminSaveButton>{t.notifications.save}</AdminSaveButton>
      </AdminForm>
    </div>
  );
}
