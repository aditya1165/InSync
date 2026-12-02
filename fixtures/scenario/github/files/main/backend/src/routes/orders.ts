export interface OrderLine {
  sku: string;
  quantity: number;
  unitPrice: number;
}

export interface Order {
  id: string;
  customerId: string;
  lines: OrderLine[];
  created_at: string;
}

export function listOrders(orders: Order[]) {
  return {
    items: orders.map((order) => ({
      id: order.id,
      total: orderTotal(order),
      created_at: order.created_at,
    })),
  };
}

export function orderLineCount(order: Order): number {
  return order.lines.length;
}

export function isEmptyOrder(order: Order): boolean {
  return orderLineCount(order) === 0;
}

export function orderTotal(order: Order): number {
  let total = 0;
  for (const line of order.lines) {
    total += line.quantity * line.unitPrice;
  }
  return Math.round(total * 100) / 100;
}
