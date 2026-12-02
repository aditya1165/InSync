import { useEffect, useState } from "react";

export interface OrderSummary {
  id: string;
  total: number;
  created_at: string;
}

export function useOrders() {
  const [data, setData] = useState<{ items: OrderSummary[] } | null>(null);
  useEffect(() => {
    fetch("/orders")
      .then((response) => response.json())
      .then(setData);
  }, []);
  return { data };
}
