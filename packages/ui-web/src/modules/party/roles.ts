import type { WerewolfRole } from '@gamebox/core/party/secrets';
import type { NightStep } from '@gamebox/core/party/werewolf';

export const ROLES: Readonly<Record<WerewolfRole, { name: string; does: string }>> = {
  wolf: { name: 'Lobo', does: 'Cada noche elegís juntos a una víctima. De día, disimula.' },
  villager: { name: 'Aldeano', does: 'Descubre a los lobos hablando y votando.' },
  seer: { name: 'Vidente', does: 'Cada noche descubres si alguien es lobo.' },
  guard: { name: 'Guardián', does: 'Cada noche proteges a alguien. Nunca a la misma persona dos veces seguidas.' },
  witch: { name: 'Bruja', does: 'Tienes una poción que salva y otra que mata. Una vez cada una.' },
};
export const CALLS: Readonly<Record<NightStep, string>> = {
  guard: 'El guardián abre los ojos y señala a quién protege.',
  seer: 'La vidente abre los ojos y señala de quién sospecha.',
  wolf: 'Los lobos abren los ojos y señalan a su víctima.',
  witch: 'La bruja abre los ojos. Enséñale quién va a morir.',
};
