function isValidUrl(candidate) {
  if (/\s/.test(candidate)) return false;

  if (/^(https?|ftp):\/\/[^\s]+$/i.test(candidate)) {
    try {
      const parsed = new URL(candidate);
      return Boolean(parsed.hostname && (parsed.hostname.includes('.') || parsed.hostname === 'localhost'));
    } catch {
      return false;
    }
  }

  if (/^mailto:[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i.test(candidate)) {
    return true;
  }

  if (/^www\.[a-z0-9-]+(\.[a-z0-9-]+)+([/?#][^\s]*)?$/i.test(candidate)) {
    try {
      const parsed = new URL(`https://${candidate}`);
      return /\.[a-z]{2,}$/i.test(parsed.hostname);
    } catch {
      return false;
    }
  }

  return false;
}

function isValidColor(candidate) {
  if (/\r|\n/.test(candidate) || candidate.length > 100) return false;

  // HEX (#rgb, #rgba, #rrggbb, #rrggbbaa)
  if (/^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(candidate)) {
    return true;
  }

  // RGB / RGBA (comma-separated or space-separated CSS Color 4)
  const rgbComma = candidate.match(
    /^rgba?\(\s*([\d.]+%?)\s*,\s*([\d.]+%?)\s*,\s*([\d.]+%?)(?:\s*,\s*([\d.]+%?)\s*)?\)$/i
  );
  const rgbSpace = candidate.match(
    /^rgba?\(\s*([\d.]+%?)\s+([\d.]+%?)\s+([\d.]+%?)(?:\s*\/\s*([\d.]+%?)\s*)?\)$/i
  );
  const rgbMatch = rgbComma || rgbSpace;
  if (rgbMatch) {
    const channels = [rgbMatch[1], rgbMatch[2], rgbMatch[3]].map((ch) => {
      if (ch.endsWith('%')) {
        const pct = Number(ch.slice(0, -1));
        return !Number.isNaN(pct) && pct >= 0 && pct <= 100;
      }
      const num = Number(ch);
      return !Number.isNaN(num) && num >= 0 && num <= 255;
    });
    if (channels.every(Boolean)) return true;
  }

  // HSL / HSLA (comma-separated or space-separated CSS Color 4)
  const hslComma = candidate.match(
    /^hsla?\(\s*([-\d.]+)(?:deg|rad|grad|turn)?\s*,\s*([\d.]+)%\s*,\s*([\d.]+)%(?:\s*,\s*([\d.]+%?)\s*)?\)$/i
  );
  const hslSpace = candidate.match(
    /^hsla?\(\s*([-\d.]+)(?:deg|rad|grad|turn)?\s+([\d.]+)%\s+([\d.]+)%(?:\s*\/\s*([\d.]+%?)\s*)?\)$/i
  );
  const hslMatch = hslComma || hslSpace;
  if (hslMatch) {
    const sat = Number(hslMatch[2]);
    const light = Number(hslMatch[3]);
    if (!Number.isNaN(sat) && sat >= 0 && sat <= 100 && !Number.isNaN(light) && light >= 0 && light <= 100) {
      return true;
    }
  }

  // Modern CSS color spaces
  if (/^(oklch|oklab|lch|lab|hwb|color)\(\s*[\d.%+\-a-z\s/]+\s*\)$/i.test(candidate)) {
    return true;
  }

  return false;
}

export function detectType(text) {
  if (typeof text !== 'string') return 'text';
  const t = text.trim();
  if (!t) return 'text';

  // 1. Link
  if (isValidUrl(t)) {
    return 'link';
  }

  // 2. Color
  if (isValidColor(t)) {
    return 'color';
  }

  // 3. Code file names
  if (/^[\w.-]+\.(js|mjs|cjs|ts|tsx|jsx|css|scss|sass|less|html|htm|json|jsonc|py|java|c|cpp|cc|h|hpp|cs|go|rs|php|sql|sh|bash|zsh|ps1|yml|yaml|xml|toml|ini|env|md)$/i.test(t)) {
    return 'code';
  }

  // 4. Score-based code detection
  let score = 0;
  const lines = t.split(/\r?\n/);

  // Strict JSON
  if ((t.startsWith('{') && t.endsWith('}')) || (t.startsWith('[') && t.endsWith(']'))) {
    try {
      JSON.parse(t);
      return 'code';
    } catch {
      if (/^\s*"[^"]+"\s*:/.test(t)) score += 2;
    }
  }

  // Markdown fenced code blocks
  if (/^```[\w-]*\r?\n[\s\S]*```$/m.test(t)) return 'code';

  // HTML / XML / SVG / JSX
  if (/^\s*<!doctype\s+html/i.test(t)) score += 4;
  if (/^\s*<[a-z][a-z0-9-]*(\s[^<>]*)?>[\s\S]*<\/[a-z][a-z0-9-]*>\s*$/i.test(t)) score += 4;
  if (/<\/?[a-z][a-z0-9-]*(\s+[a-z_:.-]+(?:=(?:"[^"]*"|'[^']*'|[^\s>]+))?)*\s*\/?>/i.test(t)) score += 2;

  // JS / TS / General programming syntax
  if (/^\s*(const|let|var|function|async\s+function|class|import|export|interface|type|enum|public|private|protected)\b/m.test(t)) {
    score += 3;
  }
  if (/=>|===|!==|\?\?=|\?\./.test(t)) score += 3;
  if (/(&&|\|\||!=|==)/.test(t)) score += 2;
  if (/\b(console\.(log|error|warn|info|table)|document\.(getElementById|querySelector|createElement)|window\.|chrome\.)\b/.test(t)) {
    score += 3;
  }
  if (/\b(const|let|var)\s+[\w$]+\s*=/.test(t)) score += 2;
  if (/^\s*return\s+[^;]+;\s*$/m.test(t)) score += 2;

  // CSS
  if (/[.#]?[\w-]+\s*\{[^{}]*:[^;{}]+;?[^{}]*\}/.test(t)) score += 4;
  if (/^\s*--[\w-]+\s*:\s*[^;\n]+;?\s*$/m.test(t)) score += 3;
  if (/^\s*[\w-]+\s*:\s*[^;\n]+;\s*$/m.test(t)) score += 2;
  if (/var\(--[\w-]+\)|@media\b|@keyframes\b|@import\b/.test(t)) score += 2;

  // Python / Go / Rust / C / Java / PHP
  if (/^\s*(def\s+\w+\s*\(|class\s+\w+.*:|from\s+\w+\s+import\s+|#include\s+<|package\s+\w+|fn\s+\w+\s*\()/m.test(t)) {
    score += 4;
  }

  // SQL
  if (/^\s*(SELECT\s+.+\s+FROM|INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM|CREATE\s+TABLE|ALTER\s+TABLE|DROP\s+TABLE)\b/im.test(t)) {
    score += 4;
  }

  // CLI / Shell commands
  if (/^\s*(\$\s+)?(npm|npx|yarn|pnpm|git|docker|kubectl|curl|wget|pip|pip3|python|python3|node|sudo|chmod|mkdir|cd)\s+[^\n]+$/m.test(t)) {
    if (/(--\w|\/|\||&&|\binstall\b|\bcommit\b|\bpush\b|\bpull\b|\bclone\b|\brun\b|\bbuild\b)/i.test(t)) {
      score += 3;
    }
  }

  // Structural balance & indentation
  const openBraces = (t.match(/[{[(]/g) || []).length;
  const closeBraces = (t.match(/[}\])]/g) || []).length;
  if (openBraces > 0 && openBraces === closeBraces) score += 1;

  if (lines.length >= 2) {
    const indentedLines = lines.filter((l) => /^( {2,}|\t+)\S/.test(l)).length;
    if (indentedLines >= Math.max(1, Math.floor(lines.length * 0.4))) score += 1;

    const codeTerminated = lines.filter((l) => /[;{}]\s*$/.test(l.trim())).length;
    if (codeTerminated >= Math.ceil(lines.length * 0.5)) score += 2;
  }

  // Strong guard against natural-language prose
  const words = t.split(/\s+/).filter(Boolean);
  const avgLen = words.reduce((acc, w) => acc + w.length, 0) / Math.max(words.length, 1);
  const hasStrongCodeSyntax = /[{};<>]|=>|===|!==|\$\(|--[\w-]+|\b(SELECT\s+.+\s+FROM|function\s+\w+|const\s+\w+\s*=|let\s+\w+\s*=|def\s+\w+\s*\()\b/i.test(t);
  if (words.length >= 4 && avgLen < 8 && !hasStrongCodeSyntax) {
    score -= 4;
  }

  return score >= 3 ? 'code' : 'text';
}

function splitCamelBoundaries(str) {
  return str
    .replace(/([\p{Ll}\p{N}])([\p{Lu}])/gu, '$1 $2')
    .replace(/([\p{Lu}]+)([\p{Lu}][\p{Ll}])/gu, '$1 $2');
}

export const Transformers = {
  cleanText(str) {
    if (typeof str !== 'string') return '';
    return str
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '')
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
      .replace(/<(br|hr)\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|tr|h[1-6]|blockquote|section|article)>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/(&#39;|&apos;)/gi, "'")
      .replace(/&mdash;/gi, '—')
      .replace(/&ndash;/gi, '–')
      .replace(/&hellip;/gi, '...')
      .replace(/&#(\d+);/g, (_m, dec) => {
        const code = Number(dec);
        return code >= 32 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
      })
      .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
        const code = parseInt(hex, 16);
        return code >= 32 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
      })
      .split('\n')
      .map((line) => line.replace(/[ \t]+/g, ' ').trim())
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  },

  toUpper(str) {
    return typeof str === 'string' ? str.toUpperCase() : '';
  },

  toLower(str) {
    return typeof str === 'string' ? str.toLowerCase() : '';
  },

  toTitle(str) {
    if (typeof str !== 'string') return '';
    return str
      .toLowerCase()
      .replace(/(^|[\s\-_/([{"'“‘])([\p{L}\p{N}])/gu, (_match, prefix, char) => `${prefix}${char.toUpperCase()}`);
  },

  toCamel(str) {
    if (typeof str !== 'string') return '';
    const spaced = splitCamelBoundaries(str)
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
    if (!spaced) return '';
    const parts = spaced.split(/\s+/);
    return parts
      .map((word, idx) => {
        const lower = word.toLowerCase();
        if (idx === 0) return lower;
        return lower.charAt(0).toUpperCase() + lower.slice(1);
      })
      .join('');
  },

  toSlug(str) {
    if (typeof str !== 'string') return '';
    return splitCamelBoundaries(str)
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s_-]+/gu, ' ')
      .trim()
      .replace(/[\s_-]+/g, '-')
      .replace(/^-+|-+$/g, '');
  },

  formatJsonResult(str) {
    if (typeof str !== 'string' || !str.trim()) {
      return { ok: false, value: str || '', error: 'Empty input' };
    }

    try {
      let parsed = JSON.parse(str.trim());
      if (typeof parsed === 'string') {
        const inner = parsed.trim();
        if ((inner.startsWith('{') && inner.endsWith('}')) || (inner.startsWith('[') && inner.endsWith(']'))) {
          try {
            parsed = JSON.parse(inner);
          } catch {
            // Keep string value
          }
        }
      }
      return { ok: true, value: JSON.stringify(parsed, null, 2), error: null };
    } catch (err) {
      return { ok: false, value: str, error: err?.message || 'Invalid JSON' };
    }
  },

  beautifyJson(str) {
    return Transformers.formatJsonResult(str).value;
  }
};