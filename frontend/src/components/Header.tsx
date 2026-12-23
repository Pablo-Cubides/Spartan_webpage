// components/Header.tsx
"use client";
import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import Image from "next/image";
import ModalLogin from "@/components/ModalLogin";
import { useAuth, signOut } from "@/lib/firebase";
import { removeTokenCookie, setTokenCookie } from "@/lib/api";
import {
  clearCachedHeaderProfiles,
  readCachedHeaderProfile,
  writeCachedHeaderProfile,
} from "@/lib/client/header-profile-cache";

interface UserProfile {
  role?: string;
  alias?: string;
  name?: string;
}

export default function Header() {
  const [modalOpen, setModalOpen] = useState(false);
  const { user, loading } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);

  // Prevent hydration mismatch by only rendering auth-dependent UI after mount
  useEffect(() => {
    setMounted(true);
  }, []);

  // Fetch user profile to get role
  useEffect(() => {
    const fetchUserRole = async () => {
      if (!user) {
        setUserProfile(null);
        return;
      }

      try {
        const token = await user.getIdToken();
        setTokenCookie(token);

        // El perfil de la cabecera (nombre y rol) se guarda 10 min en la pestaña: no se pide en cada carga
        const cached = readCachedHeaderProfile(user.uid);
        if (cached) {
          setUserProfile(cached);
          return;
        }

        const res = await fetch("/api/users/profile", {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });

        if (res.ok) {
          const data = await res.json();
          setUserProfile(data.user);
          if (data.user) writeCachedHeaderProfile(user.uid, data.user);
        }
      } catch (err) {
        console.error("Error fetching user role:", err);
      }
    };

    if (mounted && !loading && user) {
      fetchUserRole();
    }
  }, [user, loading, mounted]);

  // Cerrar el menú móvil con Escape
  useEffect(() => {
    if (!navOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setNavOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navOpen]);

  // Desplegable de usuario (F5/U10): Escape lo cierra y devuelve el foco al botón; un clic fuera lo cierra.
  const userMenuRef = useRef<HTMLDivElement>(null);
  const userButtonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuOpen(false);
        userButtonRef.current?.focus();
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      if (!userMenuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [menuOpen]);

  const handleSignOut = async () => {
    await signOut();
    removeTokenCookie();
    clearCachedHeaderProfiles();
    setUserProfile(null);
    setMenuOpen(false);
  };

  // Skeleton button that matches the "Iniciar Sesión" button exactly
  const AuthSkeleton = () => (
    <button
      disabled
      className="flex min-w-[84px] max-w-[480px] cursor-default items-center justify-center overflow-hidden rounded-lg h-11 px-4 bg-[#303030] text-transparent text-sm font-bold leading-normal tracking-[0.015em] animate-pulse"
    >
      <span className="truncate">Cargando...</span>
    </button>
  );

  const navLinks = [
    { href: "/blog", label: "Blog" },
    { href: "/herramientas", label: "Herramientas" },
    { href: "/nosotros", label: "Nosotros" },
  ];

  return (
    <>
      <header className="relative flex items-center justify-between gap-2 border-b border-solid border-b-[#303030] px-4 py-2 md:px-10 md:py-3">
        <div className="flex items-center text-white">
          <Link
            href="/"
            className="flex min-h-11 min-w-11 items-center gap-3 text-white"
          >
            <Image
              width={32}
              height={32}
              src="/Triarvon/triarvon-mark-one-color-transparent.png"
              alt="Triarvon, ir al inicio"
              className="object-contain shrink-0 invert"
            />
            <span className="hidden sm:inline-block font-display font-bold tracking-wider text-xl">
              TRIARVON
            </span>
          </Link>
        </div>
        <div className="flex items-center justify-end flex-1 gap-2 md:gap-8">
          <nav
            aria-label="Navegación principal"
            className="hidden md:flex items-center gap-9"
          >
            {navLinks.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                className="flex min-h-11 items-center text-sm font-medium leading-normal text-white hover:text-gray-300 transition-colors"
              >
                {l.label}
              </Link>
            ))}
          </nav>
          <div className="flex gap-2">
            {!mounted || loading ? (
              <AuthSkeleton />
            ) : user ? (
              <div className="relative" ref={userMenuRef}>
                <button
                  ref={userButtonRef}
                  type="button"
                  onClick={() => setMenuOpen(!menuOpen)}
                  aria-expanded={menuOpen}
                  aria-controls="menu-usuario"
                  className="flex items-center gap-2 cursor-pointer overflow-hidden rounded-lg h-11 px-3 md:px-4 bg-[#303030] text-white text-sm font-bold leading-normal tracking-[0.015em] hover:bg-[#404040] transition-colors"
                >
                  <span className="truncate max-w-[110px] md:max-w-[150px]">
                    {userProfile?.alias ||
                      userProfile?.name ||
                      user.displayName ||
                      user.email?.split("@")[0] ||
                      "Usuario"}
                  </span>
                  <svg
                    aria-hidden="true"
                    className={`w-4 h-4 transition-transform ${menuOpen ? "rotate-180" : ""}`}
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M19 9l-7 7-7-7"
                    />
                  </svg>
                </button>
                {menuOpen && (
                  <div
                    id="menu-usuario"
                    className="absolute right-0 mt-2 w-48 bg-[#1a1a1a] border border-[#303030] rounded-lg shadow-lg z-50">
                    <Link
                      href="/perfil"
                      onClick={() => setMenuOpen(false)}
                      className="block px-4 py-3 text-sm text-white hover:bg-[#303030] transition-colors"
                    >
                      Mi Perfil
                    </Link>
                    {userProfile?.role === "admin" && (
                      <Link
                        href="/admin"
                        onClick={() => setMenuOpen(false)}
                        className="block px-4 py-3 text-sm text-amber-400 hover:bg-[#303030] transition-colors"
                      >
                        ⚙️ Panel Admin
                      </Link>
                    )}
                    <button
                      onClick={handleSignOut}
                      className="w-full text-left px-4 py-3 text-sm text-red-400 hover:bg-[#303030] transition-colors"
                    >
                      Cerrar Sesión
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <button
                onClick={() => setModalOpen(true)}
                className="flex cursor-pointer items-center justify-center rounded-lg h-11 px-3 md:px-4 bg-[#303030] text-white text-sm font-bold leading-normal tracking-[0.015em] whitespace-nowrap hover:bg-[#404040] transition-colors"
              >
                Iniciar Sesión
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setNavOpen((v) => !v)}
            aria-expanded={navOpen}
            aria-controls="menu-movil"
            aria-label={navOpen ? "Cerrar menú" : "Abrir menú"}
            className="md:hidden flex h-11 w-11 items-center justify-center rounded-lg text-white hover:bg-[#303030] transition-colors"
          >
            <svg
              aria-hidden="true"
              width={24}
              height={24}
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              viewBox="0 0 24 24"
            >
              {navOpen ? (
                <path d="M6 6l12 12M18 6L6 18" />
              ) : (
                <path d="M4 7h16M4 12h16M4 17h16" />
              )}
            </svg>
          </button>
        </div>
        {navOpen && (
          <nav
            id="menu-movil"
            aria-label="Navegación principal (móvil)"
            className="md:hidden absolute left-0 right-0 top-full z-40 border-b border-[#303030] bg-[#141414] px-4 py-2"
          >
            <ul className="flex flex-col">
              {navLinks.map((l) => (
                <li key={l.href}>
                  <Link
                    href={l.href}
                    onClick={() => setNavOpen(false)}
                    className="flex min-h-11 items-center text-base font-medium text-white hover:text-gray-300"
                  >
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        )}
      </header>
      <ModalLogin open={modalOpen} onClose={() => setModalOpen(false)} />
    </>
  );
}
