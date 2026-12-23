import { Connection, PublicKey } from "@solana/web3.js";
import type { PaymentProof } from "./types";

const RPC: Record<string, string> = {
  devnet: "https://api.devnet.solana.com",
  "mainnet-beta": "https://api.mainnet-beta.solana.com",
};

/**
 * Verify a payment proof by checking the Solana transaction on-chain.
 * Returns true if the transaction is confirmed, involves the correct
 * recipient, and the amount matches.
 */
export async function verifyPaymentProof(
  proof: PaymentProof,
  expectedAmount: number,
  expectedRecipient: PublicKey,
  network: "devnet" | "mainnet-beta" = "devnet"
): Promise<boolean> {
  if (network !== "devnet" || !Number.isSafeInteger(expectedAmount) || expectedAmount <= 0) return false;
  const connection = new Connection(RPC[network], "confirmed");

  try {
    const tx = await connection.getTransaction(proof.signature, {
      commitment: "confirmed",
      maxSupportedTransactionVersion: 0,
    });

    if (!tx || proof.amount !== expectedAmount || proof.recipient !== expectedRecipient.toBase58()) return false;
    if (!tx.meta || tx.meta.err) return false;

    // Check expiry — reject proofs older than 5 minutes
    const txTime = tx.blockTime ?? 0;
    const age = Date.now() / 1000 - txTime;
    if (age < 0 || age > 300) return false;

    // Check recipient is in account keys
    const accountKeys =
      tx.transaction.message.getAccountKeys?.().staticAccountKeys ??
      (tx.transaction.message as any).accountKeys;

    const recipientBase58 = expectedRecipient.toBase58();
    const hasRecipient = accountKeys.some(
      (k: PublicKey) => k.toBase58() === recipientBase58
    );
    if (!hasRecipient) return false;

    // Check the post-balance of the recipient increased by at least expectedAmount
    // (this is a simplified check — full check would parse the token transfer instruction)
    const preBalances = tx.meta?.preTokenBalances ?? [];
    const postBalances = tx.meta?.postTokenBalances ?? [];

    for (const post of postBalances) {
      if (post.owner !== recipientBase58 ||
          post.mint !== "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU" ||
          post.uiTokenAmount.decimals !== 6) continue;
      const pre = preBalances.find((p) => p.accountIndex === post.accountIndex);
      if (pre && (pre.mint !== post.mint || pre.owner !== post.owner)) continue;
      const preLamports = BigInt(pre?.uiTokenAmount.amount ?? 0);
      const postLamports = BigInt(post.uiTokenAmount.amount);
      if (postLamports - preLamports === BigInt(expectedAmount)) return true;
    }

    return false;
  } catch {
    return false;
  }
}
