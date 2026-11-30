import { NextResponse, type NextRequest } from "next/server";
import { shouldShowPortal } from "@/lib/portail";
import { updateSession } from "@/lib/supabase/proxy";

export async function proxy(request: NextRequest) {
  // Arrivée par un lien extérieur : page légère « Où voulez-vous travailler ? » (à chaque ouverture du lien).
  const u = request.nextUrl;
  if (
    shouldShowPortal({
      method: request.method,
      pathname: u.pathname,
      search: u.search,
      host: request.headers.get("host") ?? u.host,
      header: (n) => request.headers.get(n),
    })
  ) {
    const res = NextResponse.rewrite(new URL("/bienvenue", request.url));
    res.headers.set("Cache-Control", "private, no-store");
    // Le service worker ne garde pas cette page à la place de l'accueil.
    res.headers.set("X-ZT-Portail", "1");
    return res;
  }
  return updateSession(request);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
