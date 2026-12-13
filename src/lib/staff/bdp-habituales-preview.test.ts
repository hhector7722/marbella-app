import assert from 'node:assert/strict'
import test from 'node:test'
import { asignarAvisador, AVISADORES, devolverAvisador, nombreVisibleCliente, normalizarBusqueda } from './bdp-habituales-preview.ts'

test('los 40 avisadores son seleccionables si están libres', () => {
  assert.equal(AVISADORES.length, 40)
  assert.equal(AVISADORES[0], 1)
  assert.equal(AVISADORES.at(-1), 40)
  assert.deepEqual(asignarAvisador({}, 7, 'Albert'), {7: 'Albert'})
})

test('no sobrescribe un número ocupado ni acepta números fuera del panel', () => {
  const antes = {7: 'Albert'}
  assert.equal(asignarAvisador(antes, 7, 'Anna'), antes)
  assert.equal(asignarAvisador(antes, 41, 'Anna'), antes)
  assert.equal(devolverAvisador(antes, 7, 'Anna'), antes)
})

test('devolver libera el número sin cambiar los otros y permite reutilizarlo', () => {
  const despues = devolverAvisador({7: 'Albert', 12: 'Marc'}, 7, 'Albert')
  assert.deepEqual(despues, {12: 'Marc'})
  assert.deepEqual(asignarAvisador(despues, 7, 'Anna'), {7: 'Anna', 12: 'Marc'})
})

test('el buscador no exige mayúsculas ni acentos', () => {
  assert.ok(normalizarBusqueda('Albert').startsWith(normalizarBusqueda(' AL ')))
  assert.equal(normalizarBusqueda('Núria'), normalizarBusqueda('nuria'))
})

test('Albert no puede reservar el 7 hasta devolver el 2', () => {
  const desayuno = asignarAvisador({}, 2, 'Albert')
  assert.equal(asignarAvisador(desayuno, 7, 'Albert'), desayuno)
  const devuelto = devolverAvisador(desayuno, 2, 'Albert')
  assert.deepEqual(asignarAvisador(devuelto, 7, 'Albert'), {7: 'Albert'})
})

test('shows only first name without losing the searchable full name',()=>{
  const nombre = '  Àlex   de la Torre  '
  assert.equal(nombreVisibleCliente(nombre),'Àlex')
  assert.ok(normalizarBusqueda(nombre).includes(normalizarBusqueda('Torre')))
  assert.equal(nombreVisibleCliente('cliente de paso',999999),'cliente de paso')
})
