export interface NotificationSettingsRecord {
  userId: string;
  emailOptIn: boolean;
}

export function getNotificationPreferences(settings: NotificationSettingsRecord) {
  return { email_opt_in: settings.emailOptIn };
}
