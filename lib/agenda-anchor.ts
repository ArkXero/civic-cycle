/** Stable in-page anchor id for an agenda item on the meeting detail page. */
export function agendaAnchor(order: string) {
  return `item-${order.replace(/[^\w-]/g, '-') || 'unnumbered'}`
}
