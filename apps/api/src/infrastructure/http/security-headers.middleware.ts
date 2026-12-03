import type { NextFunction, Request, Response } from "express";

/**
 * Cabeceras de endurecimiento mínimas para una API JSON.
 * Alternativa a Helmet sin dependencia extra (AGENTS.md).
 */
export function securityHeadersMiddleware(
  _req: Request,
  res: Response,
  next: NextFunction,
): void {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
  );
  res.setHeader("Cross-Origin-Resource-Policy", "same-site");
  next();
}
