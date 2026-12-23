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
