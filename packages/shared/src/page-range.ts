export function parsePageRange(
  input: string,
  totalPages: number
): { valid: true; pages: number[]; count: number } | { valid: false; error: string } {
  if (totalPages < 1) {
    return { valid: false, error: 'Document must have at least 1 page' };
  }

  const trimmed = input.trim();
  if (!trimmed || trimmed.toUpperCase() === 'ALL') {
    const pages = Array.from({ length: totalPages }, (_, i) => i + 1);
    return { valid: true, pages, count: pages.length };
  }

  const parts = trimmed.split(',').map((p) => p.trim());
  if (parts.some((p) => p.length === 0)) {
    return { valid: false, error: 'Page range contains an empty segment' };
  }

  const selected = new Set<number>();

  for (const part of parts) {
    if (/^\d+$/.test(part)) {
      const page = Number(part);
      if (page < 1 || page > totalPages) {
        return {
          valid: false,
          error: `Page ${page} is out of range (1-${totalPages})`,
        };
      }
      selected.add(page);
    } else if (/^\d+-\d+$/.test(part)) {
      const [startStr, endStr] = part.split('-');
      const start = Number(startStr);
      const end = Number(endStr);
      if (start < 1 || end > totalPages || start > end) {
        return {
          valid: false,
          error: `Invalid range "${part}" for ${totalPages}-page document`,
        };
      }
      for (let p = start; p <= end; p++) {
        selected.add(p);
      }
    } else {
      return {
        valid: false,
        error: `Malformed page range "${part}". Use formats like 1-5 or 2,4,6`,
      };
    }
  }

  if (selected.size === 0) {
    return { valid: false, error: 'At least one page must be selected' };
  }

  const pages = Array.from(selected).sort((a, b) => a - b);
  return { valid: true, pages, count: pages.length };
}
