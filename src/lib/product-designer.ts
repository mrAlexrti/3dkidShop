import type { Prisma } from "@prisma/client";

// Reserve one internal attribute so existing product characteristics keep their meaning.
export const productDesignerKey = "3dkid:designer";
export const productDesignerMaxLength = 120;

export function getProductDesigner(attributes: readonly { key: string; value: string }[]) {
  return attributes.find(attribute => attribute.key === productDesignerKey)?.value.trim() || undefined;
}

// The caller already holds the product lock or is creating the product in this transaction.
export async function saveProductDesigner(tx: Prisma.TransactionClient, productId: string, designer: string | undefined) {
  if (designer === undefined) return;
  await tx.productAttribute.deleteMany({ where: { productId, key: productDesignerKey } });
  if (designer) await tx.productAttribute.create({ data: { productId, key: productDesignerKey, value: designer } });
}
