import type { Prisma } from "@prisma/client";
// Project only failed groups, so an empty relation means manufacture is possible.
export const availabilityVariantInclude = {
  selections: true,
  filamentGroups: {
    where: { alternatives: { none: { filament: { isAvailable: true } } } },
    select: { id: true },
  },
} satisfies Prisma.ProductVariantInclude;

export const adminAvailabilityVariantInclude = {
  ...availabilityVariantInclude,
  filamentGroups: {
    orderBy: { position: "asc" },
    select: { id: true, position: true, _count: { select: { alternatives: true } },
      alternatives: { where: { filament: { isAvailable: true } }, select: { filamentId: true }, take: 1 } },
  },
} satisfies Prisma.ProductVariantInclude;

export function variantFilamentSummary(groups: { position: number; _count: { alternatives: number }; alternatives: unknown[] }[]) {
  return {
    groups: groups.length,
    alternatives: groups.reduce((count, group) => count + group._count.alternatives, 0),
    blocked: groups.filter((group) => !group.alternatives.length).map((group) => group.position + 1),
  };
}

export const publicProductInclude = {
  images: { orderBy: [{ order: "asc" }, { id: "asc" }], take: 10 },
  options: { include: { values: { where: { OR: [{ retiredAt: null }, { option: { product: { optionMode: "LEGACY" } } }] } } } },
  variants: { where: { retiredAt: null }, include: availabilityVariantInclude },
} satisfies Prisma.ProductInclude;

// Card prices use the same offer and manufacturing rules as before. Only the
// fields needed by that calculation and the gallery card are read here.
export const productCardSelect = {
  id: true, slug: true, name: true, nameEn: true, hoverGifUrl: true, isNew: true,
  price: true, oldPrice: true, optionMode: true, isActive: true, isOrderable: true,
  images: { ...publicProductInclude.images, select: { id: true, url: true, alt: true } },
  options: { select: {
    id: true, kind: true, name: true,
    values: { ...publicProductInclude.options.include.values,
      select: { id: true, value: true, valueEn: true, price: true, retiredAt: true, displayPosition: true } },
  } },
  variants: { where: publicProductInclude.variants.where, select: {
    id: true, price: true, isAvailable: true, retiredAt: true,
    selections: { select: { optionId: true, valueId: true } },
    filamentGroups: availabilityVariantInclude.filamentGroups,
  } },
} satisfies Prisma.ProductSelect;
