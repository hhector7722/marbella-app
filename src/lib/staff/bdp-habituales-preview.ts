export const AVISADORES = Array.from({ length: 40 }, (_, index) => index + 1)
export type ReservasAvisadores = Record<number, string>

export function asignarAvisador(reservas: ReservasAvisadores, numero: number, cliente: string): ReservasAvisadores {
  if (!Number.isInteger(numero) || numero < 1 || numero > 40 || !cliente || reservas[numero] || Object.values(reservas).includes(cliente)) return reservas
  return { ...reservas, [numero]: cliente }
}

export function devolverAvisador(reservas: ReservasAvisadores, numero: number, cliente: string): ReservasAvisadores {
  if (reservas[numero] !== cliente) return reservas
  const siguientes = { ...reservas }
  delete siguientes[numero]
  return siguientes
}

export function normalizarBusqueda(texto: string) {
  return texto.trim().toLocaleLowerCase('es').normalize('NFD').replace(/\p{Diacritic}/gu, '')
}

// Display name only. Search, accessible labels and BDP identity use the complete record.
export function nombreVisibleCliente(nombre: string, codigo?: number): string {
  const texto = nombre.trim()
  return codigo === 999999 ? texto : texto.split(/\s+/u, 1)[0]
}
