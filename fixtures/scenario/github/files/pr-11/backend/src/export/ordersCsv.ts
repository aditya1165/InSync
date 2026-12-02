import type { Order } from "../routes/orders";
import { orderTotal } from "../routes/orders";

// Same rows as the GET /orders list endpoint; dates are shown in the admin's local time.
const formatLocal = (iso: string) => new Date(iso).toLocaleString();

export function ordersToCsv(orders: Order[]): string {
  const header = "id,total,created_at";
  const rows = orders.map((order) =>
    [order.id, orderTotal(order).toFixed(2), formatLocal(order.created_at)].join(","),
  );
  return [header, ...rows].join("\n");
}
