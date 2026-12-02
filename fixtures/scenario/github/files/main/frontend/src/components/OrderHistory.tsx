import { useOrders } from "../hooks/useOrders";

export function OrderHistory() {
  const { data: orders } = useOrders();
  if (!orders) return <p>Loading…</p>;
  return (
    <section>
      <h2>Order history</h2>
      <ul>
        {orders.items.map((order) => (
          <li key={order.id}>
            {order.id}: {new Date(order.created_at).toLocaleDateString()}
          </li>
        ))}
      </ul>
    </section>
  );
}
