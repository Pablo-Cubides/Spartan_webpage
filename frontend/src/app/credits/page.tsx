import type { Metadata } from 'next';
import BuyCredits from '@/components/BuyCredits';
import { PRIVATE_PAGE_ROBOTS } from '@/lib/seo/metadata';

const BASE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://www.triarvon.com';

// Página de compra de la cuenta (F4/T2): fuera del índice, con título y canonical propios.
export const metadata: Metadata = {
  title: 'Comprar créditos',
  description: 'Compra créditos para usar las herramientas de IA de Triarvon.',
  robots: PRIVATE_PAGE_ROBOTS,
  alternates: { canonical: `${BASE_URL}/credits` },
};

export default function CreditsPage() {
  return (
    <div className="min-h-screen bg-[#181111] py-12">
      <BuyCredits />
    </div>
  );
}
