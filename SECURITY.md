# Testnet-only payment prototype

Mainnet SDK construction, middleware payment acceptance without an explicit test
verifier, and automatic x402 payments outside devnet are disabled. The balance
inspection helper checks the expected devnet USDC mint and exact amount, but is
not sufficient to authorize a paid service by itself. In-memory replay claims are
atomic only inside one process.

Before any production use, bind proof to unique signed, expiring request ID,
payer, service, amount and mint; verify the finalized transfer instruction,
consume the request and signature atomically in durable shared storage,
and ensure retry ambiguity cannot double-pay. Do not accept real funds using this code.

Synthetic verification now supports HMAC-bound GET resource/payer/mint/amount/expiry
intent and a Node 22.13+ single-host persistent SQLite ledger with unique intent and
signature claims. Enable only by explicitly wiring testIntent with a verified test
payer and synthetic transfer verifier. It is not a production RPC verifier; automatic
x402 spending remains disabled. A real finalized transfer instruction and challenge
commitment, identity verification, trusted canonical request mapping, durable shared
deployment storage and idempotent client confirmation are release prerequisites.
