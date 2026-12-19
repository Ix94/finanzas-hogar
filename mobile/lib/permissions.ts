import type { Household, Member } from './types';

/** Persona administradora del hogar: quien lo creó (o, en hogares viejos, la primera persona). */
export function founderId(household: Household | null, members: Member[]): string | null {
  return household?.founder_member_id ?? members[0]?.id ?? null;
}

/**
 * Cada persona edita o borra solo sus movimientos; la persona que creó el hogar, todos.
 * Se evalúa con el perfil activo del teléfono, así funciona aunque compartan correo.
 * (Con correos distintos, la base de datos aplica la misma regla.)
 */
export function canModifyTx(
  tx: { member_id: string | null },
  activeMember: Member | null,
  household: Household | null,
  members: Member[],
): boolean {
  if (!activeMember) return false;
  if (activeMember.id === founderId(household, members)) return true;
  return tx.member_id == null || tx.member_id === activeMember.id;
}
