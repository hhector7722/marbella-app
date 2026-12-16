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

// Hide these BDP records from the picker only. The original directory and table IDs stay intact.
const hiddenPickerCodes = new Set([1, 10, 15, 17, 21, 30, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64])

export function clienteVisibleEnSelector(codigo: number): boolean {
  return !hiddenPickerCodes.has(codigo)
}

export function nombreClienteEnSelector(nombre: string, codigo: number, panelAuxiliar = false): string {
  if (panelAuxiliar && codigo === 38) return 'Superacció'
  if (panelAuxiliar && codigo === 65) return 'Xavi'
  const [primero, segundo] = nombre.trim().split(/\s+/u)
  if (segundo && (codigo === 7 || codigo === 19 || codigo === 35)) return primero + ' ' + segundo
  if (segundo && codigo === 54) return primero + ' ' + segundo.charAt(0).toLocaleUpperCase('es')
  return nombreVisibleCliente(nombre, codigo)
}
