import { useEffect, useState } from "react";

export interface NotificationPreferences {
  email_opt_in: boolean;
}

export function useNotificationPreferences() {
  const [data, setData] = useState<NotificationPreferences | null>(null);
  useEffect(() => {
    fetch("/notifications/preferences")
      .then((response) => response.json())
      .then(setData);
  }, []);
  return { data };
}
