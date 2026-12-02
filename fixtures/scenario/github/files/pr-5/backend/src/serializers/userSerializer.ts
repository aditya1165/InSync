export interface UserRecord {
  id: string;
  login: string;
  displayName: string;
  avatarUrl: string;
  emailVerified: boolean;
}

export function serializeUser(user: UserRecord) {
  return {
    id: user.id,
    display_name: user.displayName,
    avatar_url: user.avatarUrl,
  };
}
