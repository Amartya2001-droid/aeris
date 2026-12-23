import { afterEach, expect, test, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { PublicKey } from "@solana/web3.js";
import type { Request, Response } from "express";
import { IntentSigner, SqliteIntentLedger } from "./intent";
import { buildPaymentHeader, requirePayment } from "./middleware";
import { X402Client } from "./client";

const roots: string[] = [];
afterEach(() => { vi.unstubAllGlobals(); roots.splice(0).forEach(path => rmSync(path, { recursive: true, force: true })); });

test("signed intent + persistent signature claims are scoped and consumed once", async () => {
  const directory = mkdtempSync(join(tmpdir(), "aeris-intent-")); roots.push(directory);
  const database = join(directory, "claims.sqlite");
  const ledger = new SqliteIntentLedger(database);
  const signer = new IntentSigner(randomBytes(32));
  const recipient = new PublicKey("11111111111111111111111111111111");
  const verify = vi.fn(async (_proof, _intent) => true); // synthetic transfer only
  const gate = (db: SqliteIntentLedger) => requirePayment({ amount: 10, recipient, testIntent: {
    signer, ledger: db, getPayer: async req => req.headers.authorization ?? null, verify,
  }});
  const request = async (handler: ReturnType<typeof gate>, url: string, payer?: string, proof?: string) => {
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn(), setHeader: vi.fn() };
    const next = vi.fn();
    await handler({ method:"GET", originalUrl:url, headers:{ authorization:payer, "x-payment":proof } } as unknown as Request,
      res as unknown as Response, next);
    return { status: res.status.mock.calls[0]?.[0], body: res.json.mock.calls[0]?.[0], accepted:next.mock.calls.length };
  };
  let reopened: SqliteIntentLedger | undefined;
  try {
    const handler = gate(ledger);
    expect((await request(handler, "/report?x=1")).status).toBe(401);
    const issued = await request(handler,"/report?x=1","payer-a");
    expect(issued.status).toBe(402);
    const proof = { signature:"synthetic-a", amount:10, recipient:recipient.toBase58(), paidAt:Math.floor(Date.now()/1000), challenge:issued.body.challenge };
    const header = buildPaymentHeader(proof);
    expect((await request(handler,"/report?x=2","payer-a",header)).status).toBe(402);
    expect((await request(handler,"/report?x=1","payer-b",header)).status).toBe(402);
    expect((await request(handler,"/report?x=1","payer-a",buildPaymentHeader({...proof,challenge:"invalid"}))).status).toBe(402);
    expect(verify).not.toHaveBeenCalled();
    const race = await Promise.all([request(handler,"/report?x=1","payer-a",header),request(handler,"/report?x=1","payer-a",header)]);
    expect(race.reduce((n,r)=>n+r.accepted,0)).toBe(1);
    reopened = new SqliteIntentLedger(database);
    expect((await request(gate(reopened),"/report?x=1","payer-a",header)).accepted).toBe(0);
    const second = await request(gate(reopened),"/report?x=1","payer-a");
    expect((await request(gate(reopened),"/report?x=1","payer-a",buildPaymentHeader({...proof,challenge:second.body.challenge}))).accepted).toBe(0);
    expect((await request(gate(reopened),"/report?x=1","payer-a",buildPaymentHeader({...proof,signature:"synthetic-b",challenge:second.body.challenge}))).accepted).toBe(1);
  } finally { reopened?.close(); ledger.close(); }
});

test("automatic 402 spending fails closed", async () => {
  const pay = vi.fn();
  vi.stubGlobal("fetch",vi.fn().mockResolvedValue(new Response(null,{status:402})));
  await expect(new X402Client({pay},{}).fetch("https://example.invalid")).rejects.toThrow("unavailable");
  expect(pay).not.toHaveBeenCalled();
});
