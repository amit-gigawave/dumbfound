import { AwsClient } from "aws4fetch";

/*
 * Signed, expiring GET links for files in the PRIVATE R2 bucket (the
 * full-quality masters in sculptures/). Used by scripts/share-model.mjs; a
 * future buyer page could reuse it server-side. Never import it from client
 * code: it needs the R2 secret.
 *
 * Env: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_PRIVATE_BUCKET.
 */

/** R2 (like S3) refuses presigned links valid for longer than 7 days. */
export const MAX_EXPIRES_SECONDS = 7 * 24 * 60 * 60;

export interface R2Credentials {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
}

/** The credentials from the environment, or the names of the missing variables. */
export function r2CredentialsFromEnv(
  env: Record<string, string | undefined> = process.env,
): R2Credentials | { missing: string[] } {
  const names = ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_PRIVATE_BUCKET"];
  const missing = names.filter((n) => !env[n]);
  if (missing.length) return { missing };
  return {
    accountId: env.R2_ACCOUNT_ID!,
    accessKeyId: env.R2_ACCESS_KEY_ID!,
    secretAccessKey: env.R2_SECRET_ACCESS_KEY!,
    bucket: env.R2_PRIVATE_BUCKET!,
  };
}

/**
 * A URL that downloads `key` (e.g. "sculptures/bajaj-ganesha.glb") from the
 * private bucket for `expiresSeconds`. `downloadName` makes the browser save it
 * under that file name instead of the key.
 */
export async function signPrivateGet(
  creds: R2Credentials,
  key: string,
  expiresSeconds: number,
  downloadName?: string,
): Promise<string> {
  if (!Number.isInteger(expiresSeconds) || expiresSeconds < 1 || expiresSeconds > MAX_EXPIRES_SECONDS) {
    throw new RangeError(`expiresSeconds must be 1 to ${MAX_EXPIRES_SECONDS}`);
  }
  const aws = new AwsClient({
    accessKeyId: creds.accessKeyId,
    secretAccessKey: creds.secretAccessKey,
    service: "s3",
    region: "auto",
  });
  const path = key.split("/").map(encodeURIComponent).join("/");
  const target = new URL(`https://${creds.bucket}.${creds.accountId}.r2.cloudflarestorage.com/${path}`);
  target.searchParams.set("X-Amz-Expires", String(expiresSeconds));
  if (downloadName) {
    target.searchParams.set(
      "response-content-disposition",
      `attachment;filename="${downloadName.replace(/["\\\r\n]/g, "")}"`,
    );
  }
  const signed = await aws.sign(target.toString(), { method: "GET", aws: { signQuery: true } });
  return signed.url;
}
