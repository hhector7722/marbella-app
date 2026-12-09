---
documento: DOMINIO-TESORERIA
clase: vivo
estado: vigente
capa: ingenieria
normativo: true
precedencia: 20
responsable: propiedad del producto
revisado: 2026-10-08
caducidad: 6 meses
depende_de: PRINCIPIOS, GLOSARIO, RECORRIDOS
supersede: —
---

# DOMINIO · Tesorería (cierre de caja)

Qué número es cada magnitud del cierre diario y cómo se obtiene el esperado. Términos en [GLOSARIO](../../GLOSARIO.md). Recorrido en [RECORRIDOS R5](../../1-producto/RECORRIDOS.md).

---

## 1. Fórmulas

```
esperado = ventas − pendiente + cobros − tarjeta
descuadre = efectivo contado − esperado
```

Equivalente, con el mismo signo de descuadre que el histórico de cierres (positivo = sobra efectivo en el cajón):

```
(ventas − pendiente + cobros) − (tarjeta + efectivo contado) = − descuadre
```

El redondeo a céntimo es el último paso. No se clampa a cero.

---

## 2. Origen de cada magnitud

| Magnitud | Qué es | Qué entra | Qué no entra |
|---|---|---|---|
| **Ventas** | Importe facturado hoy | Tickets cuyo día contable es hoy | Cobros de deuda de otra fecha |
| **Tarjeta** | Cobrado con datáfonos hoy | Pagos con tarjeta de ventas de hoy **y** de cobros de otra fecha pagados hoy con tarjeta | Efectivo |
| **Efectivo** | Cobrado en efectivo hoy | Recuento del cajón (paso 2) | Tarjeta |
| **Pendiente** | Ventas de hoy que no se pagan hoy | `cobro_pendiente` de tickets facturados hoy | Deuda antigua que sigue abierta |
| **Cobros** | Ingresos de hoy que liquidan pendiente de otra fecha | Pagos (tarjeta o efectivo) de tickets facturados otro día, cobrados hoy | Ventas de hoy |

El productor de ventas, tarjeta, pendiente y cobros es `get_closing_sales_breakdown`. El productor del esperado y del descuadre, a partir de esas magnitudes (editables) y del recuento, es `computeCashClosingBalance`.

---

## 3. Reglas

- Un cobro de otra fecha pagado con datáfono **es tarjeta y es cobro**. Sube las dos líneas. No se imputa otra vez al efectivo esperado.
- Un cobro de otra fecha pagado en efectivo **es cobro y no es tarjeta**. Sube el esperado.
- Da igual si el cliente paga dos días después o cuatro meses después: entra el día en que se cobra, no hay tope de antigüedad.
- Pendiente de hoy vive en ventas. Al cobrarse el mismo día deja de ser pendiente y pasa a tarjeta o a efectivo según la forma de pago.
- El descuadre se muestra. No se ajusta solo. Un cierre confirmado no se edita en silencio: una corrección es un movimiento nuevo con motivo, salvo orden explícita de revertir el cálculo del día.
- `COMPROBANTE` no es venta ni pendiente.
- Una **compra de urgencia** pagada con dinero de **Tpv 2** retira ese efectivo de la caja Tpv 2 (movimiento `OUT` con su desglose). Si ese día aún **no existe un cierre**, ese importe —con el mismo tipo y cantidad de billetes y monedas— se suma automáticamente al **Efectivo** del cierre. Si ya hay un cierre ese día, no se suma: contar dos veces el mismo efectivo es un defecto.
- Los TPV no son tarjeta: el efectivo que entra y sale de una caja Tpv es efectivo contado, nunca `Tarjeta` ni `Pendiente`.
- En una compra con vuelto, el destino del cambio debe ser una caja real que haya aportado dinero a esa misma compra. Si solo una caja real ha aportado dinero, esa caja es el destino automático. Si varias lo han aportado, se elige entre ellas al guardar el desglose del cambio. Los identificadores TPV temporales sin caja real no pueden recibir un movimiento de entrada.

- Una compra con vuelto se registra por el importe neto en cada caja afectada, sin asiento independiente de vuelto. El desglose es la diferencia de denominaciones entregadas y recibidas, con cantidades negativas cuando corresponda. Si se emplean varias cajas, cada una conserva su efecto neto; si el vuelto supera lo entregado por una caja ordinaria, su efecto neto es una entrada. TPV2 conserva su conciliación diferida y requiere una aportación neta positiva; si el vuelto la agota o supera, debe elegirse otra caja aportante como destino.

---

### Pago en efectivo de horas extra

- Desde el detalle de una semana cerrada, «Crear salida» permite seleccionar trabajadores y pagar importes completos o parciales dentro de sus pendientes. Cada pago requiere su desglose exacto de billetes y monedas.
- Una confirmación registra un único `OUT` en la caja operativa, con el total y el desglose agregado. `overtime_cash_payments` conserva la semana, el trabajador, el importe y las denominaciones de cada pago asociado. El movimiento y sus pagos se guardan en la misma transacción; el movimiento aplica las reglas habituales de saldo e inventario.
- El detalle semanal descuenta los pagos de caja registrados del importe devengado. La marca manual de pagado sigue disponible para liquidaciones realizadas fuera de caja. El efectivo registrado no altera el cálculo de las horas ni el coste devengado.
- Una salida guardada puede editarse desde «Salidas registradas» en el detalle semanal o desde el detalle de Movements: concepto, importe, denominaciones y trabajadores incluidos. La asociación se identifica por `overtime_cash_payments`, no por el concepto. Un único editor y una RPC transaccional sustituyen el reparto, recalculan el total y aplican la diferencia de efectivo sin cambiar el identificador, la fecha ni la caja original.
- Al eliminar la salida desde Movements se revierten sus efectos en caja y se retiran los pagos asociados del cómputo semanal. Quitar el último pago desde el editor requiere confirmación y elimina la salida. Los pagos de otras salidas de esa semana permanecen intactos.

---

## 4. Cuando falta un dato

- Sin tickets del día: ventas, tarjeta de venta y pendiente quedan a cero. No se finge un cero de «no lo sé»: el cierre puede seguir con cifras tecleadas a mano desde el papel y las fotos.
- Si el puente aún no ha reenviado el ticket antiguo cobrado hoy, los cobros pueden salir del concepto 107 de caja BDP. En ese caso la tarjeta auto-rellenada **no** incluye la parte de datáfono de esos cobros: hay que copiar el total de los datáfonos. Cuando el ticket sí llega, la tarjeta auto-rellenada ya los incluye.
- Prohibido sustituir el esperado por `cobro_efectivo` de los tickets del día cuando la resta queda negativa. Esa negativa es el caso normal si la tarjeta incluye cobros de otra fecha.

---

## 5. Invariantes

| ID | Afirmación |
|---|---|
| INV-T01 | `esperado = round(ventas − pendiente + cobros − tarjeta)` |
| INV-T02 | `descuadre = round(efectivo_contado − esperado)` |
| INV-T03 | La tarjeta de auto-relleno es al menos la suma de `cobro_tarjeta` de los tickets facturados hoy |
| INV-T04 | Los cobros no forman parte de ventas |
| INV-T05 | El pendiente del día es solo de tickets facturados ese día y aún no cobrados |
| INV-T06 | El esperado no se clampa a cero |
| INV-T07 | Un cobro de deuda no tiene tope de antigüedad: entra el día en que se cobra |
| INV-T08 | Sin cierre previo ese día, el dinero de Tpv 2 gastado en compras se suma al Efectivo del cierre con el mismo desglose |
| INV-T09 | El vuelto de una compra solo entra en una caja real que aportó dinero a esa compra; con una sola caja elegible, el destino es automático |
| INV-T10 | Cada caja afectada por una compra registra su efecto neto (entregado menos vuelto) y su desglose neto, sin asiento separado de vuelto |
