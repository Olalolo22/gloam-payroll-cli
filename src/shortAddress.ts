import { ShortAddressError, resolveReceiveTag, type ShortAddressReader } from "@gloamtrade/sdk";

/** What a short `gloamr3.` address leads to: the full `gloamr2.` address, or why it can't be paid right now. */
export type ShortAddressAnswer = { tag: string } | { error: string };

/** Lookups sent at the same time, so a long list does not trip a public RPC's rate limit. */
const LOOKUPS_AT_ONCE = 5;

/**
 * Look up short Gloam addresses (`gloamr3.…`, 36 characters) and return the full address behind each.
 *
 * A short address points at a post-quantum address's keys, written once on Base mainnet. The SDK
 * reads them back and checks that they are exactly the bytes the short address names, so a wrong or
 * dishonest RPC can make a lookup fail but can never swap in someone else's address. Never throws.
 */
export async function resolveShortAddresses(
  shortTags: readonly string[],
  opts?: { reader?: ShortAddressReader }
): Promise<Map<string, ShortAddressAnswer>> {
  const unique = [...new Set(shortTags)];
  const answers = new Map<string, ShortAddressAnswer>();
  for (let i = 0; i < unique.length; i += LOOKUPS_AT_ONCE) {
    await Promise.all(
      unique.slice(i, i + LOOKUPS_AT_ONCE).map(async (short) => {
        try {
          answers.set(short, { tag: await resolveReceiveTag(short, opts?.reader ? { client: opts.reader } : {}) });
        } catch (err) {
          answers.set(short, {
            error:
              err instanceof ShortAddressError
                ? err.message
                : "Could not look up this short Gloam address. Use the full address (gloamr2.…).",
          });
        }
      })
    );
  }
  return answers;
}
