import type { Order } from "../routes/orders";
import { orderTotal } from "../routes/orders";

export function ordersToCsv(orders: Order[]): string {
  const header = "id,total,created_at";
  const rows = orders.map((order) =>
    [order.id, orderTotal(order).toFixed(2), order.created_at].join(","),
  );
  return [header, ...rows].join("\n");
}
