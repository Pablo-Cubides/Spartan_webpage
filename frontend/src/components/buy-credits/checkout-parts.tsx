/**
 * Piezas de presentación del checkout de créditos, sin estado ni dependencias de Firebase,
 * para poder renderizarlas en pruebas (tests/payments/mercadopago-only.test.tsx).
 *
 * Solo MercadoPago y solo COP: Stripe está apagado (FLAGS.PAYMENT_STRIPE_ENABLED = false,
 * docs/adr/004-mercadopago-only.md). No se muestran precios en USD.
 */

export interface CheckoutPackage {
  id: number;
  name: string;
  credits: number;
  price: number;
}

export const formatCOP = (amount: number) =>
  new Intl.NumberFormat("es-CO").format(amount);

export function PackageCard({
  pkg,
  selected,
  popular,
  onSelect,
}: {
  pkg: CheckoutPackage;
  selected: boolean;
  popular: boolean;
  onSelect?: () => void;
}) {
  return (
    <div
      onClick={onSelect}
      className={`relative bg-[#1e1a1a] rounded-2xl p-6 border-2 transition-all cursor-pointer hover:scale-[1.02] hover:shadow-xl ${
        selected
          ? "border-[#c20909] shadow-lg shadow-red-900/20"
          : "border-[#342d2d] hover:border-[#c20909]/50"
      }`}
    >
      {popular && (
        <div className="absolute -top-3 left-1/2 -translate-x-1/2">
          <span className="bg-[#c20909] text-white text-xs font-bold px-4 py-1 rounded-full">
            MÁS POPULAR
          </span>
        </div>
      )}

      <div className="text-center pt-2">
        <div className="text-lg font-medium text-[#b2a4a4] mb-2">
          {pkg.name}
        </div>

        <div className="text-5xl font-bold text-[#d4af37] mb-1">
          {pkg.credits.toLocaleString()}
        </div>
        <div className="text-sm text-[#b2a4a4] mb-6">créditos</div>

        <div className="text-3xl font-bold text-white mb-6">
          ${formatCOP(pkg.price)} COP
        </div>

        <button className="w-full bg-[#c20909] hover:bg-red-700 text-white py-3 px-4 rounded-xl font-bold transition-colors">
          Seleccionar
        </button>
      </div>
    </div>
  );
}

export function CheckoutSummary({ pkg }: { pkg: CheckoutPackage }) {
  return (
    <div className="space-y-4 mb-8">
      <div className="flex justify-between items-center py-3 border-b border-[#342d2d]">
        <span className="text-[#b2a4a4]">Paquete</span>
        <span className="text-white font-medium">{pkg.name}</span>
      </div>
      <div className="flex justify-between items-center py-3 border-b border-[#342d2d]">
        <span className="text-[#b2a4a4]">Créditos</span>
        <span className="text-[#d4af37] font-bold text-xl">
          {pkg.credits.toLocaleString()}
        </span>
      </div>
      <div className="flex justify-between items-center py-3 border-b border-[#342d2d]">
        <span className="text-[#b2a4a4]">Método de pago</span>
        <span className="text-white font-medium">
          MercadoPago (PSE, tarjeta, Nequi y más)
        </span>
      </div>
      <div className="flex justify-between items-center py-3">
        <span className="text-[#b2a4a4]">Total a pagar</span>
        <span className="text-white font-bold text-2xl">
          ${formatCOP(pkg.price)} COP
        </span>
      </div>
    </div>
  );
}
