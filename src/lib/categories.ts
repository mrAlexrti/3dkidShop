import { cache } from "react";
import { prisma } from "@/lib/prisma";

export type CategoryTreeChild = {
  id: string;
  name: string;
  nameEn: string;
  slug: string;
  imageUrl: string | null;
  order: number;
};

export type CategoryTreeNode = CategoryTreeChild & {
  children: CategoryTreeChild[];
};

/** Единственный read-only источник дерева категорий для runtime-компонентов. */
export const getCategoryTree = cache(async (): Promise<CategoryTreeNode[]> => {
  const rows = await prisma.category.findMany({
    orderBy: [{ order: "asc" }, { name: "asc" }, { id: "asc" }],
    select: { id: true, name: true, nameEn: true, slug: true, imageUrl: true, order: true, parentId: true },
  });
  const roots: CategoryTreeNode[] = [];
  const children = new Map<string, CategoryTreeChild[]>();
  for (const { parentId, ...category } of rows) {
    if (parentId === null) roots.push({ ...category, children: [] });
    else {
      const siblings = children.get(parentId);
      if (siblings) siblings.push(category);
      else children.set(parentId, [category]);
    }
  }
  for (const root of roots) root.children = children.get(root.id) ?? [];
  return roots;
});

export function getCategoryIdsForSlug(tree: CategoryTreeNode[], slug?: string) {
  if (!slug) return null;

  const root = tree.find((category) => category.slug === slug);
  if (root) return [root.id, ...root.children.map((child) => child.id)];

  const child = tree.flatMap((category) => category.children).find((category) => category.slug === slug);
  return child ? [child.id] : [];
}
