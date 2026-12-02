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
  const cents = order.lines.reduce((sum, line) => sum + line.quantity * Math.round(line.unitPrice * 100), 0);
  return cents / 100;
}
