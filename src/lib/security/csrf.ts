import { NextResponse } from "next/server";

/**
 * Validacao estrita de Origin/Host contra CSRF em rotas mutaveis.
 */
export function verifyCsrfOrigin(request: Request): NextResponse | null {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return null;
  }

  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host");

  // Requisicoes same-origin de browsers modernos sempre enviam Origin em POST/PUT/PATCH/DELETE
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost !== host) {
        return NextResponse.json(
          { error: "Requisição bloqueada por proteção CSRF (origem inválida)." },
          { status: 403 }
        );
      }
    } catch {
      return NextResponse.json(
        { error: "Cabeçalho Origin malformado." },
        { status: 403 }
      );
    }
  }

  return null;
}
