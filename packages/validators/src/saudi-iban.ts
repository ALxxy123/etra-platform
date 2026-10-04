/** Saudi IBAN shape and ISO 13616 MOD-97 checksum. Does not verify ownership. */
export function normalizeSaudiIban(raw: string): string | null {
  const iban = raw.replace(/\s+/g, '').toUpperCase();
  if (!/^SA\d{22}$/.test(iban)) return null;
  const rearranged = `${iban.slice(4)}2810${iban.slice(2, 4)}`;
  let remainder = 0;
  for (const digit of rearranged)
    remainder = (remainder * 10 + Number(digit)) % 97;
  return remainder === 1 ? iban : null;
}
