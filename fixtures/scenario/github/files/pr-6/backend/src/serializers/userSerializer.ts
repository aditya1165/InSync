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
    user_name: user.login,
    avatar_url: user.avatarUrl,
    email_verified: user.emailVerified,
  };
}
