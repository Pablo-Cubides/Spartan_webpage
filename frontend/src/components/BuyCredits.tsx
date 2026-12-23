"use client";

import { useState, useEffect } from "react";
import Image from "next/image";
import { useAuth } from "@/lib/firebase";
import {
  CheckoutSummary,
  PackageCard,
  type CheckoutPackage,
} from "@/components/buy-credits/checkout-parts";

/**
 * Compra de créditos: solo MercadoPago y solo COP (docs/adr/004-mercadopago-only.md).
 * La otra pasarela está apagada tras su bandera (ver el ADR); este componente no la ofrece.
 */
interface CreditPackage extends CheckoutPackage {
  description?: string;
}

type CheckoutStep = "package" | "confirm";

// Con la BD caída (503) la compra se para en el servidor antes de crear la preferencia de MercadoPago: no hay cobro
const PURCHASES_PAUSED_MESSAGE =
  "Las compras están pausadas temporalmente. Vuelve a intentarlo más tarde: no se ha hecho ningún cobro.";

export default function BuyCredits() {
  const { user: firebaseUser } = useAuth();
  const [packages, setPackages] = useState<CreditPackage[]>([]);
  const [selectedPackage, setSelectedPackage] = useState<CreditPackage | null>(
    null,
  );
  const [currentStep, setCurrentStep] = useState<CheckoutStep>("package");
  const [loading, setLoading] = useState(false);
  const [fetching, setFetching] = useState(true);
  const [error, setError] = useState("");
  const [purchasesPaused, setPurchasesPaused] = useState(false);
  const [userCredits, setUserCredits] = useState<number>(0);
  const [paymentStatus, setPaymentStatus] = useState("");

  useEffect(() => {
    if (
      !firebaseUser ||
      new URLSearchParams(window.location.search).get("status") !== "success"
    )
      return;
    const purchaseId = sessionStorage.getItem("pending_credit_purchase");
    // MercadoPago añade payment_id a la URL de vuelta: con él, el servidor confirma la compra sin esperar al webhook
    const returnedPaymentId = new URLSearchParams(window.location.search).get(
      "payment_id",
    );
    if (!purchaseId && !returnedPaymentId) {
      setPaymentStatus(
        "Estamos confirmando tu pago. Revisa tu saldo en unos minutos.",
      );
      return;
    }
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    let attempts = 0;
    const check = async () => {
      try {
        const token = await firebaseUser.getIdToken();
        const response = returnedPaymentId
          ? await fetch("/api/credits/confirm", {
              method: "POST",
              headers: {
                Authorization: `Bearer ${token}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                payment_id: returnedPaymentId,
                ...(purchaseId ? { purchase_id: Number(purchaseId) } : {}),
              }),
              cache: "no-store",
            })
          : await fetch(
              `/api/credits/status?purchase_id=${encodeURIComponent(purchaseId as string)}`,
              {
                headers: { Authorization: `Bearer ${token}` },
                cache: "no-store",
              },
            );
        if (!response.ok) throw new Error("status_unavailable");
        const data = await response.json();
        if (stopped) return;
        if (data.status === "completed") {
          setUserCredits(data.credits);
          setPaymentStatus(
            `Pago confirmado. Se añadieron ${data.credits_received} créditos.`,
          );
          sessionStorage.removeItem("pending_credit_purchase");
          return;
        }
        if (data.status === "failed") {
          setPaymentStatus("El pago no fue completado.");
          return;
        }
      } catch {
        if (stopped) return;
      }
      setPaymentStatus(
        "Pago pendiente de confirmación. Tu saldo se actualizará al recibir la notificación.",
      );
      if (++attempts < 12) timer = setTimeout(check, 5000);
    };
    check();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [firebaseUser]);

  // Fetch packages and user info
  useEffect(() => {
    const fetchData = async () => {
      try {
        // Fetch packages
        const res = await fetch("/api/credits/packages");
        if (res.ok) {
          const data = await res.json();
          setPackages(data.packages || []);
        } else if (res.status === 503) {
          setPurchasesPaused(true);
        } else {
          setError("Error al cargar los paquetes");
        }

        // Fetch user credits if logged in
        if (firebaseUser) {
          const token = await firebaseUser.getIdToken();
          const profileRes = await fetch("/api/users/profile", {
            headers: { Authorization: `Bearer ${token}` },
          });
          if (profileRes.ok) {
            const profileData = await profileRes.json();
            setUserCredits(profileData.user?.credits || 0);
          }
        }
      } catch {
        setError("Error de conexión al cargar los paquetes");
      } finally {
        setFetching(false);
      }
    };
    fetchData();
  }, [firebaseUser]);

  const handleSelectPackage = (pkg: CreditPackage) => {
    setSelectedPackage(pkg);
    setCurrentStep("confirm");
    setError("");
  };

  const handleBuyCredits = async () => {
    if (!selectedPackage || purchasesPaused) return;
    if (!firebaseUser) {
      setError("Inicia sesión para comprar créditos");
      return;
    }

    setLoading(true);
    setError("");

    const baseUrl = window.location.origin;
    const backUrls = {
      success: `${baseUrl}/credits?status=success`,
      failure: `${baseUrl}/credits?status=failure`,
      cancel: `${baseUrl}/credits?status=cancelled`,
    };

    try {
      const response = await fetch("/api/credits/buy", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${await firebaseUser.getIdToken()}`,
        },
        body: JSON.stringify({
          package_id: selectedPackage.id,
          back_urls: backUrls,
        }),
      });

      if (response.ok) {
        const data = await response.json();
        const paymentUrl =
          data.preference?.init_point || data.preference?.sandbox_init_point;

        if (paymentUrl) {
          sessionStorage.setItem(
            "pending_credit_purchase",
            String(data.purchase.id),
          );
          window.location.href = paymentUrl;
        } else {
          setError("No se pudo obtener la URL de pago");
        }
      } else if (response.status === 503) {
        setPurchasesPaused(true);
      } else {
        const errorData = await response.json().catch(() => ({}));
        setError(errorData.error || "Error al procesar la compra");
      }
    } catch {
      setError("Error de conexión");
    } finally {
      setLoading(false);
    }
  };

  const goBack = () => {
    setCurrentStep("package");
    setSelectedPackage(null);
  };

  // Get most popular package (middle one or largest)
  const popularPackageId =
    packages.length > 0 ? packages[Math.floor(packages.length / 2)]?.id : null;

  if (fetching) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh]">
        <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-[#c20909] mb-4"></div>
        <p className="text-[#b2a4a4]">Cargando paquetes...</p>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-4 py-8">
      {/* Header with Logo */}
      <div className="text-center mb-10">
        <div className="flex justify-center mb-6">
          <Image
            src="/Logo triarvon club - sin fondo.webp"
            alt="Triarvon"
            width={240}
            height={240}
            className="object-contain"
          />
        </div>
        <h1 className="text-4xl font-bold text-white mb-3">Comprar Créditos</h1>
        <p className="text-[#b2a4a4] text-lg">
          Potencia tu experiencia Triarvon con créditos premium
        </p>

        {/* Current Credits Display */}
        {firebaseUser && (
          <div className="mt-4 inline-flex items-center gap-2 bg-[#342d2d] px-6 py-3 rounded-full">
            <span className="text-[#b2a4a4]">Tu saldo actual:</span>
            <span className="text-2xl font-bold text-[#d4af37]">
              {userCredits}
            </span>
            <span className="text-[#b2a4a4]">créditos</span>
          </div>
        )}
      </div>

      {/* Progress Steps */}
      <div className="flex justify-center mb-10">
        <div className="flex items-center gap-4">
          <div
            className={`flex items-center gap-2 ${currentStep === "package" ? "text-white" : "text-[#b2a4a4]"}`}
          >
            <div
              className={`w-10 h-10 rounded-full flex items-center justify-center font-bold ${
                currentStep === "package"
                  ? "bg-[#c20909] text-white"
                  : selectedPackage
                    ? "bg-green-600 text-white"
                    : "bg-[#342d2d] text-[#b2a4a4]"
              }`}
            >
              {selectedPackage ? "✓" : "1"}
            </div>
            <span className="hidden sm:inline font-medium">Paquete</span>
          </div>

          <div className="w-12 h-0.5 bg-[#342d2d]"></div>

          <div
            className={`flex items-center gap-2 ${currentStep === "confirm" ? "text-white" : "text-[#b2a4a4]"}`}
          >
            <div
              className={`w-10 h-10 rounded-full flex items-center justify-center font-bold ${
                currentStep === "confirm"
                  ? "bg-[#c20909] text-white"
                  : "bg-[#342d2d] text-[#b2a4a4]"
              }`}
            >
              2
            </div>
            <span className="hidden sm:inline font-medium">Confirmar</span>
          </div>
        </div>
      </div>

      {purchasesPaused && (
        <div
          role="alert"
          className="mb-6 p-4 bg-yellow-900/30 border border-yellow-500/50 rounded-xl"
        >
          <p className="text-yellow-200 text-center">
            {PURCHASES_PAUSED_MESSAGE}
          </p>
        </div>
      )}

      {/* Error Display */}
      {error && (
        <div className="mb-6 p-4 bg-red-900/30 border border-red-500/50 rounded-xl">
          <p className="text-red-400 text-center">{error}</p>
        </div>
      )}

      {paymentStatus && (
        <p role="status" className="mb-4 text-sm text-white">
          {paymentStatus}
        </p>
      )}

      {/* Step 1: Package Selection */}
      {currentStep === "package" && (
        <div>
          <h2 className="text-2xl font-bold text-white text-center mb-6">
            Elige tu paquete de créditos
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {packages.map((pkg) => (
              <PackageCard
                key={pkg.id}
                pkg={pkg}
                selected={selectedPackage?.id === pkg.id}
                popular={pkg.id === popularPackageId}
                onSelect={() => handleSelectPackage(pkg)}
              />
            ))}
          </div>
        </div>
      )}

      {/* Step 2: Confirmation (MercadoPago, COP) */}
      {currentStep === "confirm" && selectedPackage && (
        <div>
          <button
            onClick={goBack}
            className="flex items-center gap-2 text-[#b2a4a4] hover:text-white mb-6 transition-colors"
          >
            ← Volver a paquetes
          </button>

          <div className="max-w-lg mx-auto">
            <div className="bg-[#1e1a1a] rounded-2xl p-8 border border-[#342d2d]">
              <h2 className="text-2xl font-bold text-white text-center mb-6">
                Confirmar Compra
              </h2>

              <CheckoutSummary pkg={selectedPackage} />

              <button
                onClick={handleBuyCredits}
                disabled={loading || purchasesPaused}
                className="w-full bg-[#c20909] hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed text-white py-4 px-6 rounded-xl font-bold text-lg transition-colors flex items-center justify-center gap-2"
              >
                {loading ? (
                  <>
                    <div className="animate-spin rounded-full h-5 w-5 border-t-2 border-white"></div>
                    Procesando...
                  </>
                ) : (
                  <>
                    Proceder al Pago
                    <svg
                      className="w-5 h-5"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M14 5l7 7m0 0l-7 7m7-7H3"
                      />
                    </svg>
                  </>
                )}
              </button>

              <p className="text-[#b2a4a4] text-sm text-center mt-4">
                Serás redirigido a MercadoPago para completar el pago de forma
                segura.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Info Section */}
      <div className="mt-12 bg-[#1e1a1a] rounded-2xl p-6 border border-[#342d2d]">
        <h3 className="text-lg font-bold text-white mb-4 flex items-center gap-2">
          <svg
            className="w-5 h-5 text-[#d4af37]"
            fill="currentColor"
            viewBox="0 0 20 20"
          >
            <path
              fillRule="evenodd"
              d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z"
              clipRule="evenodd"
            />
          </svg>
          Información Importante
        </h3>
        <ul className="space-y-2 text-sm text-[#b2a4a4]">
          <li className="flex items-start gap-2">
            <span className="text-[#c20909]">•</span>
            Los créditos se acreditan automáticamente después del pago
          </li>
          <li className="flex items-start gap-2">
            <span className="text-[#c20909]">•</span>
            Puedes usar créditos en todas las herramientas de Triarvon
          </li>
          <li className="flex items-start gap-2">
            <span className="text-[#c20909]">•</span>
            <strong className="text-white">MercadoPago:</strong> pago en pesos
            colombianos (COP) con PSE, tarjeta, Nequi, Daviplata y más
          </li>
          <li className="flex items-start gap-2">
            <span className="text-[#c20909]">•</span>
            Si tienes problemas, contacta con soporte
          </li>
        </ul>
      </div>
    </div>
  );
}
