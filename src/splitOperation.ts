/**
 * Splitting of large operations, so that no WebSocket frame gets too big.
 *
 * Some proxies (seen behind a corporate HTTPS proxy on Windows) break
 * WebSocket frames larger than about 16 KiB. A big paste would otherwise be
 * sent as one `Edit` message, then echoed back by the server in one `History`
 * message.
 */

/** JSON form of an `OpSeq`: retain (n >= 0), delete (n < 0), insert (string). */
export type JsonOp = (number | string)[];

/** Largest size of the operations of one `Edit` message, in UTF-8 bytes. */
export const MAX_OPERATION_BYTES = 8 * 1024;

/** UTF-8 size of one codepoint once encoded in a JSON string. */
function jsonCharBytes(c: string): number {
  const code = c.codePointAt(0)!;
  if (c === '"' || c === "\\") return 2;
  if (code < 0x20) return 6; // worst case: \u00XX
  if (code < 0x80) return 1;
  if (code < 0x800) return 2;
  if (code < 0x10000) return 3;
  return 4;
}

/** Number of characters an operation reads from its base document. */
function baseLength(ops: JsonOp): number {
  let n = 0;
  for (const op of ops) if (typeof op === "number") n += Math.abs(op);
  return n;
}

/**
 * Splits `ops` into `[first, rest]` such that applying `first` then `rest`
 * equals applying `ops`, and `first` fits in `maxBytes` (unless a single
 * codepoint does not). Returns `null` when `ops` already fits.
 */
export function splitOperation(
  ops: JsonOp,
  maxBytes: number = MAX_OPERATION_BYTES,
): [JsonOp, JsonOp] | null {
  if (new TextEncoder().encode(JSON.stringify(ops)).length <= maxBytes) {
    return null;
  }
  const first: JsonOp = [];
  let size = 2; // brackets
  let target = 0; // length of the document after `first`'s prefix
  let i = 0;
  let restInsert: string | undefined;
  for (; i < ops.length; i++) {
    const op = ops[i];
    if (typeof op === "number") {
      size += String(op).length + 1;
      if (size > maxBytes && first.length > 0) break;
      first.push(op);
      if (op >= 0) target += op;
      continue;
    }
    size += 3; // quotes and comma
    let taken = "";
    let count = 0;
    let remaining: string | undefined;
    for (const c of op) {
      const bytes = jsonCharBytes(c);
      if (size + bytes > maxBytes && (count > 0 || first.length > 0)) {
        remaining = op.slice(taken.length);
        break;
      }
      size += bytes;
      taken += c;
      count++;
    }
    if (count > 0) {
      first.push(taken);
      target += count;
    }
    if (remaining !== undefined) {
      restInsert = remaining;
      i++;
      break;
    }
  }
  const tail = ops.slice(i);
  if (restInsert !== undefined) tail.unshift(restInsert);
  if (tail.length === 0) return null;
  // `first` keeps the rest of the document, `rest` skips what `first` wrote.
  const remainingBase = baseLength(tail);
  if (remainingBase > 0) first.push(remainingBase);
  const rest: JsonOp = target > 0 ? [target, ...tail] : tail;
  return [first, rest];
}
