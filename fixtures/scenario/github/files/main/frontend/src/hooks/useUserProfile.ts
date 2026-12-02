import { useEffect, useState } from "react";

export interface UserProfile {
  id: string;
  user_name: string;
  avatar_url: string;
}

export function useUserProfile(userId: string) {
  const [data, setData] = useState<UserProfile | null>(null);
  useEffect(() => {
    fetch(`/users/${userId}`)
      .then((response) => response.json())
      .then(setData);
  }, [userId]);
  return { data };
}
