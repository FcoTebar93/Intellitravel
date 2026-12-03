import type { NextFunction, Request, Response } from "express";
import { randomUUID } from "node:crypto";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function createDemoReadOnlyMiddleware(enabled: boolean) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!enabled || SAFE_METHODS.has(req.method.toUpperCase())) {
      next();
      return;
    }

    res.status(403).json({
      error: {
        code: "DEMO_READ_ONLY",
        message:
          "This deployment is in demo read-only mode. Writes are disabled.",
        details: [],
        requestId: randomUUID(),
      },
    });
  };
}
