import { useUserProfile } from "../hooks/useUserProfile";

export function ProfileSettings({ userId }: { userId: string }) {
  const { data: profile } = useUserProfile(userId);
  if (!profile) return <p>Loading…</p>;
  return (
    <section>
      <h2>Profile settings</h2>
      <label>Name</label>
      <p>{profile.user_name}</p>
      <img src={profile.avatar_url} alt="" />
    </section>
  );
}
