/** What is taken out of a mention before it is sent to be judged. */
export const mentionRedactions = {
  fencedCode: /(`{3,}|~{3,})[\s\S]*?(?:\1|$)/gu,
  diffLines:
    /^(?:diff --git |index [0-9a-f]{6,}\.\.[0-9a-f]{6,}|@@ [^\n]*@@|\+\+\+ |--- ).*$/gmu,
  secrets: [
    /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/gu,
    /\bgh[pousr]_[A-Za-z0-9]{20,}\b/gu,
    /\bgithub_pat_[A-Za-z0-9_]{20,}\b/gu,
    /\bsk-[A-Za-z0-9_-]{20,}\b/gu,
    /\bAKIA[0-9A-Z]{16}\b/gu,
    /\bxox[abeprs]-[A-Za-z0-9-]{10,}\b/gu,
    /\bATATT[A-Za-z0-9_=-]{20,}/gu,
    /\b[rs]k_(?:live|test)_[A-Za-z0-9]{16,}\b/gu,
    /\bAIza[A-Za-z0-9_-]{30,}\b/gu,
    /\bnpm_[A-Za-z0-9]{30,}\b/gu,
    /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/gu,
    /\bBearer\s+[A-Za-z0-9._~+/-]{16,}=*/gu,
    /\b(?:password|passwd|secret|token|api[_-]?key)\b\s*[:=]\s*\S+/giu,
  ],
} as const;
