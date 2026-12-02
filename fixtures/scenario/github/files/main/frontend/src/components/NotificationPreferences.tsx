import { useNotificationPreferences } from "../hooks/useNotificationPreferences";

export function NotificationPreferences() {
  const { data: prefs } = useNotificationPreferences();
  if (!prefs) return <p>Loading…</p>;
  return (
    <label>
      <input type="checkbox" checked={prefs.email_opt_in} readOnly /> Email me updates
    </label>
  );
}
