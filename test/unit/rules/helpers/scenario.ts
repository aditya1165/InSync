// Runbook Part D texts (docs/runbooks/scenario-runbook.md) used by the WP2 unit tests. Scenario literals
// are allowed in tests (plan §2.5); they never appear in server/.
export const CONTRACT_PATH = 'backend/openapi.yaml';

export const BASE_CONTRACT = `openapi: 3.0.3
info:
  title: Demo API
  version: 1.0.0
paths:
  /users/{id}:
    get:
      operationId: getUserProfile
      parameters:
        - name: id
          in: path
          required: true
          schema:
            type: string
      responses:
        "200":
          description: The user's profile
          content:
            application/json:
              schema:
                $ref: "#/components/schemas/UserProfile"
  /notifications/preferences:
    get:
      operationId: getNotificationPreferences
      responses:
        "200":
          description: The user's notification preferences
          content:
            application/json:
              schema:
                $ref: "#/components/schemas/NotificationPreferences"
components:
  schemas:
    UserProfile:
      type: object
      required: [id, user_name, avatar_url]
      properties:
        id:
          type: string
        user_name:
          type: string
        avatar_url:
          type: string
    NotificationPreferences:
      type: object
      properties:
        email_opt_in:
          type: boolean
`;

const replaceOnce = (text: string, from: string, to: string): string => {
  if (!text.includes(from)) throw new Error(`scenario edit not applicable: ${from}`);
  return text.replace(from, to);
};

/** PR-A: user_name → display_name in `required` and `properties` (S-1). */
export const prA = (c: string) =>
  replaceOnce(replaceOnce(c, 'required: [id, user_name, avatar_url]', 'required: [id, display_name, avatar_url]'), '        user_name:\n', '        display_name:\n');

/** PR-B: adds email_verified (S-2). */
export const prB = (c: string) =>
  replaceOnce(c, '        avatar_url:\n          type: string\n', '        avatar_url:\n          type: string\n        email_verified:\n          type: boolean\n');

/** PR-C: replaces email_opt_in with a channels object (S-3). */
export const prC = (c: string) =>
  replaceOnce(
    c,
    '        email_opt_in:\n          type: boolean',
    '        channels:\n          type: object\n          properties:\n            email:\n              type: boolean\n            push:\n              type: boolean',
  );

export const PROFILE_SETTINGS_PATH = 'frontend/src/components/ProfileSettings.tsx';

export const PROFILE_SETTINGS = `import { useUserProfile } from "../hooks/useUserProfile";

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
`;

export const GET_USER = { method: 'GET', pathTemplate: '/users/{id}' } as const;
export const GET_PREFS = { method: 'GET', pathTemplate: '/notifications/preferences' } as const;
