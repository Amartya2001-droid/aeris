import type { Request, Response, NextFunction } from "express";
import type { X402MiddlewareOptions, PaymentProof, PaymentRequired } from "./types";
import { DEVNET_MINT, IntentSigner, type IntentLedger, type PaymentIntent } from "./intent";

/** An explicit synthetic/testnet integration only. No production payment acceptance. */
export interface TestIntentOptions {
  signer: IntentSigner;
  ledger: IntentLedger;
  /** Must return a verified payer identity; never use a client-trusted header in production. */
  getPayer: (req: Request) => Promise<string | null>;
  /** Verify transfer and signed request challenge against intent. Stub in synthetic tests. */
  verify: (proof: PaymentProof, intent: PaymentIntent) => Promise<boolean>;
}

export function requirePayment(opts: X402MiddlewareOptions & { testIntent?: TestIntentOptions }) {
  const { amount, recipient, description = "Aeris testnet payment required",
    network = "devnet", ttlSeconds = 300, testIntent } = opts;

  return async function x402Handler(req: Request, res: Response, next: NextFunction): Promise<void> {
    if (network !== "devnet" || !testIntent || !Number.isSafeInteger(amount) || amount <= 0 ||
        !Number.isSafeInteger(ttlSeconds) || ttlSeconds < 1 || ttlSeconds > 300) {
      res.status(503).json({ error: "Payment gate unavailable" }); return;
    }
    // Limit the prototype to GET requests: no unbound body or mutation.
    if (req.method !== "GET" || typeof req.originalUrl !== "string" || req.originalUrl.length > 2048 ||
        req.headers["content-length"] && req.headers["content-length"] !== "0" || req.headers["transfer-encoding"]) {
      res.status(405).json({ error: "Unsupported payment request" }); return;
    }

    try {
      const payer = await testIntent.getPayer(req);
      if (typeof payer !== "string" || !payer || payer.length > 128) {
        res.status(401).json({ error: "Verified payer required" }); return;
      }
      const scope = { payer, method: "GET" as const, resource: req.originalUrl, amount,
        recipient: recipient.toBase58(), network: "devnet" as const, mint: DEVNET_MINT };
      const header = req.headers["x-payment"];
      if (!header) {
        const challenge = testIntent.signer.issue(scope, ttlSeconds);
        const intent = testIntent.signer.verify(challenge, scope)!;
        const body: PaymentRequired = {
          x402Version: "1", description, amount, recipient: scope.recipient,
          network, expiresAt: intent.expiresAt, resource: scope.resource, challenge,
        };
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("X-402-Version", "1");
        res.status(402).json(body); return;
      }
      if (typeof header !== "string" || header.length > 8192) {
        res.status(400).json({ error: "Invalid payment proof" }); return;
      }
      let proof: PaymentProof;
      try { proof = JSON.parse(Buffer.from(header, "base64").toString("utf8")); }
      catch { res.status(400).json({ error: "Invalid payment proof" }); return; }
      const now = Math.floor(Date.now() / 1000);
      if (!proof || typeof proof.signature !== "string" || !proof.signature || proof.signature.length > 128 ||
          !Number.isSafeInteger(proof.paidAt) || proof.paidAt > now || now - proof.paidAt > ttlSeconds ||
          proof.amount !== amount || proof.recipient !== scope.recipient || !proof.challenge) {
        res.status(400).json({ error: "Invalid payment proof" }); return;
      }
      const intent = testIntent.signer.verify(proof.challenge, scope, now);
      if (!intent || !await testIntent.verify(proof, intent)) {
        res.status(402).json({ error: "Payment verification failed" }); return;
      }
      if (!testIntent.ledger.claim(intent.id, proof.signature)) {
        res.status(402).json({ error: "Payment already consumed" }); return;
      }
      (req as any).aerisPayment = proof;
      next();
    } catch {
      res.status(503).json({ error: "Payment gate unavailable" });
    }
  };
}
export function buildPaymentHeader(proof: PaymentProof): string {
  return Buffer.from(JSON.stringify(proof)).toString("base64");
}
