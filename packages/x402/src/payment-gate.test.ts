import { expect, test, vi } from "vitest";
import { PublicKey } from "@solana/web3.js";
import { requirePayment } from "./middleware";
import { verifyPaymentProof } from "./verify";
import type { Request, Response } from "express";

const recipient = new PublicKey("11111111111111111111111111111111");
const proof = { signature: "synthetic", recipient: recipient.toBase58(), amount: 1, paidAt: 1 };

test("mainnet proof is rejected without contacting RPC", async () => {
  expect(await verifyPaymentProof(proof, 1, recipient, "mainnet-beta")).toBe(false);
});

test.each([{ amount: 1, recipient }, { amount: 1, recipient, network: "mainnet-beta" as const, verifier: vi.fn() }])(
  "payment gate refuses unsupported mode", async opts => {
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    const next = vi.fn();
    await requirePayment(opts)({ headers: {} } as Request, res as unknown as Response, next);
    expect(res.status).toHaveBeenCalledWith(503);
    expect(next).not.toHaveBeenCalled();
  });
