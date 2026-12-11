"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

export function AccountShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  if (path === "/account" || path.startsWith("/account/")) {
    return <div className="sf-shell ac-shell">{children}</div>;
  }
  return children;
}
