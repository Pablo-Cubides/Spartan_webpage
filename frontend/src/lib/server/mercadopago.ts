export type PreferenceItem = {
  title: string;
  quantity: number;
  unit_price: number;
};

/** MercadoPago cobra cada ítem en pesos colombianos (D11): los precios de CreditPackage están en COP. */
export const MERCADOPAGO_CURRENCY = "COP";

export type PreferenceBackUrls = {
  success: string;
  failure: string;
  pending?: string;
};

export async function createPreference(
  items: PreferenceItem[],
  back_urls: PreferenceBackUrls,
  external_reference: string,
) {
  const mpToken = process.env.MERCADOPAGO_ACCESS_TOKEN;
  if (!mpToken) {
    throw new Error("MercadoPago token not configured");
  }

  const preferencePayload = {
    items: items.map((item) => ({
      ...item,
      currency_id: MERCADOPAGO_CURRENCY,
    })),
    back_urls,
    external_reference,
    auto_return: "approved",
  };

  const res = await fetch("https://api.mercadopago.com/checkout/preferences", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${mpToken}`,
    },
    body: JSON.stringify(preferencePayload),
  });

  if (!res.ok) {
    const errorData = await res.json();
    throw new Error(`MercadoPago error: ${JSON.stringify(errorData)}`);
  }

  return await res.json();
}
