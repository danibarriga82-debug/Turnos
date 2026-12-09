// Abreviaturas de los turnos y ausencias de un grupo para las casillas del
// cuadrante (decisión V3). Normalmente dos letras: «Ma» (Mañana), «AP»
// (Asuntos propios). Si dos coinciden, las que chocan pasan a tres letras
// para no distinguirlas solo por el color: «Mañ» y «Mar», «APr» y «APe».

/** Dos letras: las dos primeras del nombre, o las iniciales si tiene dos palabras o más. */
export function baseAbbreviation(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0]![0]! + words[1]![0]!).toUpperCase();
  const word = words[0] ?? '?';
  return word.charAt(0).toUpperCase() + word.charAt(1).toLowerCase();
}

/** Abreviaturas de tres letras que se le pueden dar a un nombre, de la más natural a la menos. */
function longerCandidates(name: string): string[] {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const out: string[] = [];
  if (words.length >= 2) {
    const [a, b] = [words[0]!, words[1]!];
    const initials = (a[0]! + b[0]!).toUpperCase();
    // «APr» (Asuntos propios): las iniciales y la siguiente letra de la segunda palabra.
    for (const ch of b.slice(1)) out.push(initials + ch.toLowerCase());
    // «AsP»: la segunda letra de la primera palabra en medio.
    for (const ch of a.slice(1)) out.push(a[0]!.toUpperCase() + ch.toLowerCase() + b[0]!.toUpperCase());
    if (words[2]) out.push(initials + words[2][0]!.toUpperCase());
  } else {
    const word = words[0] ?? '?';
    const start = word.charAt(0).toUpperCase() + word.charAt(1).toLowerCase();
    // «Mañ» (Mañana), y si no, otra letra del nombre.
    for (const ch of word.slice(2)) out.push(start + ch.toLowerCase());
  }
  return out;
}

/**
 * Abreviatura de cada tipo, distinta de las demás del grupo. Se calcula con
 * todos los tipos del grupo (también los retirados, que siguen en cuadrantes
 * pasados), y el orden de la lista decide quién se queda la primera opción.
 */
export function abbreviations(types: { id: string; name: string }[]): Map<string, string> {
  const result = new Map<string, string>();
  const byBase = new Map<string, { id: string; name: string }[]>();
  for (const t of types) {
    const base = baseAbbreviation(t.name);
    byBase.set(base, [...(byBase.get(base) ?? []), t]);
  }
  const used = new Set<string>();
  // Primero las que no chocan: se quedan con sus dos letras.
  for (const [base, group] of byBase) {
    if (group.length === 1) {
      result.set(group[0]!.id, base);
      used.add(base.toLowerCase());
    }
  }
  for (const [base, group] of byBase) {
    if (group.length === 1) continue;
    for (const t of group) {
      const pick = longerCandidates(t.name).find((c) => !used.has(c.toLowerCase()));
      // Si no queda ninguna (nombres casi iguales), un número: «Ma2».
      let abbr = pick;
      for (let n = 2; !abbr; n++) if (!used.has(`${base}${n}`.toLowerCase())) abbr = `${base}${n}`;
      result.set(t.id, abbr);
      used.add(abbr.toLowerCase());
    }
  }
  return result;
}
