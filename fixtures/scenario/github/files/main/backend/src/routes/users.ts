import { serializeUser } from "../serializers/userSerializer";
import type { UserRecord } from "../serializers/userSerializer";

export async function getUserProfile(findUser: (id: string) => Promise<UserRecord | null>, id: string) {
  const user = await findUser(id);
  return user ? serializeUser(user) : null;
}
