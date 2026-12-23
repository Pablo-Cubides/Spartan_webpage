
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

function redirectToLogin(request: NextRequest) {
    const url = request.nextUrl.clone();
    url.pathname = '/';
    url.searchParams.set('auth', 'required');
    return NextResponse.redirect(url);
}

export async function middleware(request: NextRequest) {
    const { pathname } = request.nextUrl;

    // Paths to protect
    const protectedPaths = ['/admin', '/dashboard'];

    // Check if current path matches any protected path
    const isProtected = protectedPaths.some((path) => pathname.startsWith(path));

    if (isProtected) {
        // Check for session cookie
        const session = request.cookies.get('__session')?.value;

        if (!session) {
            return redirectToLogin(request);
        }

        // La cookie es una session cookie de Firebase: su validez y el rol de administrador los comprueba el layout de
        // /admin en el servidor (src/app/admin/layout.tsx), porque en Edge no se puede usar el Admin SDK (F1/S7).
    }

    return NextResponse.next();
}

export const config = {
    // Solo las rutas protegidas. Antes corria en TODAS las peticiones de pagina
    // (cada visita de bot gastaba CPU en el middleware sin necesitarlo).
    matcher: ['/admin/:path*', '/dashboard/:path*'],
};
