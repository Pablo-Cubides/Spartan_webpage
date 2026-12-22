import type { Metadata } from "next";
import { PRIVATE_PAGE_ROBOTS } from "@/lib/seo/metadata";

const BASE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://www.triarvon.com";

// /perfil y /perfil/edit son "use client" y no pueden exportar metadata (F4/T2): fuera del índice, título propio.
export const metadata: Metadata = {
  title: "Mi perfil",
  robots: PRIVATE_PAGE_ROBOTS,
  alternates: { canonical: `${BASE_URL}/perfil` },
};

export default function PerfilLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
