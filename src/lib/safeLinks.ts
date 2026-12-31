const ALLOWED_DOMAINS = [
    "youtube.com",
    "youtu.be",
    "google.com",
    "forms.gle",
    "naver.com",
    "naver.me",
] as const;

export const BLOCKED_LINK_MESSAGE = "유튜브, 구글, 네이버 링크만 보낼 수 있어요.";

const DANGEROUS_SCHEME_REGEX = /\b(?:javascript|data|vbscript)\s*:/i;

// Matches explicit http(s) URLs, www. URLs, or bare domain-like URLs (excluding emails via negative lookbehind)
const URL_TOKEN_REGEX =
    /((?:https?:\/\/[^\s<>"']+|www\.[^\s<>"']+|(?<![@\w.-])(?:[a-z0-9-]+\.)+[a-z]{2,24}(?::\d{1,5})?(?:[/?#][^\s<>"']*)?))/gi;

const TRAILING_PUNCT_REGEX = /[),.!?;:"'”’」』>]+$/;

export function isAllowedHostname(hostname: string): boolean {
    const normalized = hostname.toLowerCase().replace(/\.+$/, "");
    if (!normalized) return false;
    return ALLOWED_DOMAINS.some(
        (domain) => normalized === domain || normalized.endsWith(`.${domain}`)
    );
}

function splitTrailingPunctuation(raw: string): { core: string; trailing: string } {
    const match = raw.match(TRAILING_PUNCT_REGEX);
    if (!match) return { core: raw, trailing: "" };
    const trailing = match[0];
    return {
        core: raw.slice(0, raw.length - trailing.length),
        trailing,
    };
}

export function parseSafeHttpUrl(rawUrl: string): URL | null {
    try {
        const parsed = new URL(rawUrl);
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
            return null;
        }
        if (!isAllowedHostname(parsed.hostname)) {
            return null;
        }
        return parsed;
    } catch {
        return null;
    }
}

export function validateMessageLinks(text: string): { ok: true } | { ok: false; reason: string } {
    if (DANGEROUS_SCHEME_REGEX.test(text)) {
        return { ok: false, reason: BLOCKED_LINK_MESSAGE };
    }

    const matches = text.match(URL_TOKEN_REGEX);
    if (!matches) {
        return { ok: true };
    }

    for (const rawMatch of matches) {
        const { core } = splitTrailingPunctuation(rawMatch);
        if (!core) continue;

        const hasHttpScheme = /^https?:\/\//i.test(core);
        const candidate = hasHttpScheme ? core : `https://${core}`;

        const parsed = parseSafeHttpUrl(candidate);
        if (!parsed) {
            return { ok: false, reason: BLOCKED_LINK_MESSAGE };
        }
    }

    return { ok: true };
}

export type MessageTextSegment =
    | { type: "text"; value: string }
    | { type: "link"; value: string; href: string };

export function splitTextIntoSafeLinkSegments(text: string): MessageTextSegment[] {
    const segments: MessageTextSegment[] = [];
    const regex = new RegExp(URL_TOKEN_REGEX.source, "gi");
    let lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = regex.exec(text)) !== null) {
        const start = match.index;
        const fullMatch = match[0];

        if (start > lastIndex) {
            segments.push({ type: "text", value: text.slice(lastIndex, start) });
        }

        const { core, trailing } = splitTrailingPunctuation(fullMatch);
        const isExplicitHttp = /^https?:\/\//i.test(core);
        const parsed = isExplicitHttp ? parseSafeHttpUrl(core) : null;

        if (parsed) {
            segments.push({ type: "link", value: core, href: parsed.href });
            if (trailing) {
                segments.push({ type: "text", value: trailing });
            }
        } else {
            segments.push({ type: "text", value: fullMatch });
        }

        lastIndex = start + fullMatch.length;
    }

    if (lastIndex < text.length) {
        segments.push({ type: "text", value: text.slice(lastIndex) });
    }

    return segments.length > 0 ? segments : [{ type: "text", value: text }];
}
