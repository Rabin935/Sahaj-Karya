import { v4 as uuidv4 } from "uuid";
import { kvStore } from "./kvStore";

/**
 * "Select the matching icon" human-verification challenge, shown after a
 * correct password and before tokens are issued (see auth.controller.ts:login
 * / humanCheckVerify). This is a lightweight, visible bot-friction step for
 * the login UI — it is not a substitute for Turnstile, which remains the
 * real anti-automation control gated on repeated failures (auth.service.ts:
 * CAPTCHA_AFTER_FAILURES). Names here must exactly match the icon components
 * mapped in frontend/src/components/human-check-icons.tsx.
 */
export const HUMAN_CHECK_ICON_POOL = [
  "Anchor", "Umbrella", "Star", "Sun", "Moon", "Cloud", "Camera", "Coffee",
  "Gift", "Key", "Leaf", "Music", "Rocket", "Shield", "Smile", "Zap",
  "Heart", "Flower2", "Fish", "Bike", "Bell", "Anvil", "Feather", "Ghost", "Gem",
] as const;

const OPTIONS_COUNT = 6;
const CHALLENGE_TTL_SECONDS = 5 * 60;

function challengeKey(challengeId: string) {
  return `human-check:${challengeId}`;
}

function pickRandom<T>(pool: readonly T[], count: number): T[] {
  const copy = [...pool];
  const picked: T[] = [];
  for (let i = 0; i < count && copy.length > 0; i++) {
    const idx = Math.floor(Math.random() * copy.length);
    picked.push(copy.splice(idx, 1)[0]);
  }
  return picked;
}

export interface HumanCheckChallenge {
  challengeId: string;
  targetIcon: string;
  options: string[];
}

/** Issues a fresh single-use challenge bound to `userId` (never trusted from the client on verify). */
export async function createHumanCheckChallenge(userId: string): Promise<HumanCheckChallenge> {
  const options = pickRandom(HUMAN_CHECK_ICON_POOL, OPTIONS_COUNT);
  const targetIcon = options[Math.floor(Math.random() * options.length)];

  const challengeId = uuidv4();
  await kvStore.set(
    challengeKey(challengeId),
    JSON.stringify({ userId, targetIcon }),
    CHALLENGE_TTL_SECONDS,
  );

  return { challengeId, targetIcon, options };
}

/**
 * Verifies and burns the challenge in one step — single-use regardless of
 * outcome, so a wrong guess can't be retried against the same challenge and
 * always requires a fresh one (a new login attempt with the correct password).
 */
export async function verifyHumanCheckChallenge(
  challengeId: string,
  selectedIcon: string,
): Promise<{ valid: boolean; userId: string | null }> {
  const raw = await kvStore.get(challengeKey(challengeId));
  await kvStore.del(challengeKey(challengeId));
  if (!raw) return { valid: false, userId: null };

  let payload: { userId: string; targetIcon: string };
  try {
    payload = JSON.parse(raw);
  } catch {
    return { valid: false, userId: null };
  }

  return { valid: payload.targetIcon === selectedIcon, userId: payload.userId };
}
