/**
 * Minimal frontmatter (YAML) serialization helpers that produce output
 * matching the format already used by KnowledgeOS book / excerpt notes:
 * plain scalars where safe, double-quoted scalars otherwise, arrays as
 * indented list items, booleans/numbers as-is, empty values as `key:`.
 */

/** Serialize a frontmatter record into the full `---` fenced block. */
export function serializeFrontmatter(fields: Record<string, unknown>): string {
  const lines: string[] = ["---"];
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined || value === null || value === "") {
      lines.push(`${key}:`);
    } else if (typeof value === "boolean" || typeof value === "number") {
      lines.push(`${key}: ${String(value)}`);
    } else if (Array.isArray(value)) {
      if (value.length === 0) {
        lines.push(`${key}:`);
      } else {
        lines.push(`${key}:`);
        for (const item of value) {
          lines.push(`  - ${yamlScalar(item)}`);
        }
      }
    } else {
      lines.push(`${key}: ${yamlScalar(String(value))}`);
    }
  }
  lines.push("---");
  return lines.join("\n");
}

/**
 * Replace the frontmatter block at the top of a markdown file, keeping the
 * rest of the body untouched. Returns the full new file content.
 */
export function replaceFrontmatter(content: string, newFrontmatter: string): string {
  const body = stripFrontmatter(content);
  return `${newFrontmatter}\n${body}`;
}

/** Extract everything after the closing `---` of the top frontmatter block. */
export function stripFrontmatter(content: string): string {
  const lines = content.split("\n");
  if (lines.length === 0 || lines[0].trim() !== "---") {
    return content;
  }
  let closingIndex = -1;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i].trim() === "---") {
      closingIndex = i;
      break;
    }
  }
  if (closingIndex === -1) {
    return content;
  }
  const body = lines.slice(closingIndex + 1).join("\n");
  return body.replace(/^\n+/, "");
}

/** Normalize a legacy/unknown value into a string list (or null). */
export function toStringList(value: unknown): string[] | null {
  if (value === undefined || value === null) return null;
  if (Array.isArray(value)) {
    const items = value.map((item) => String(item).trim()).filter(Boolean);
    return items.length > 0 ? items : null;
  }
  const text = String(value).trim();
  return text ? [text] : null;
}

function yamlScalar(value: string): string {
  const trimmed = value.trim();
  if (trimmed === "") return '""';
  // Bare booleans/null-like words would be parsed as typed scalars.
  if (/^(true|false|null|yes|no|on|off|~)$/i.test(trimmed)) {
    return JSON.stringify(trimmed);
  }
  // Multi-line values must be quoted (JSON escaping keeps \n).
  if (trimmed.includes("\n")) {
    return JSON.stringify(trimmed);
  }
  // Plain scalar: starts with a letter/digit, only letters/digits/CJK +
  // punctuation/space, and never a colon followed by space/end.
  if (/^[\p{L}\p{N}][\p{L}\p{N}\p{P}\p{Zs}]*$/u.test(trimmed) && !/:(\s|$)/.test(trimmed)) {
    return trimmed;
  }
  return JSON.stringify(trimmed);
}
