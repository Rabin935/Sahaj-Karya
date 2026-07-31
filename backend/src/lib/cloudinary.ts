import { v2 as cloudinary, type UploadApiResponse } from "cloudinary";
import { env } from "../config/env";
import { HttpError } from "../middleware/errorHandler";

let configured = false;

/**
 * Lazily configured so an instance that never uses the avatar feature doesn't
 * need real Cloudinary credentials just to boot (see config/env.ts).
 */
function assertConfigured(): void {
  if (configured) return;
  if (!env.cloudinaryCloudName || !env.cloudinaryApiKey || !env.cloudinaryApiSecret) {
    throw new HttpError(503, "Profile picture upload is not configured on this server");
  }
  cloudinary.config({
    cloud_name: env.cloudinaryCloudName,
    api_key: env.cloudinaryApiKey,
    api_secret: env.cloudinaryApiSecret,
    secure: true,
  });
  configured = true;
}

/**
 * Uploads directly from the already-validated in-memory buffer (never a
 * client-supplied path/URL) to a fixed public_id under CLOUDINARY_FOLDER, so
 * a re-upload overwrites the previous avatar instead of accumulating orphans.
 */
export async function uploadAvatar(buffer: Buffer, employeeId: string): Promise<UploadApiResponse> {
  assertConfigured();

  return new Promise<UploadApiResponse>((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: env.cloudinaryFolder,
        public_id: employeeId,
        overwrite: true,
        resource_type: "image",
        // Cap stored dimensions and re-encode — also strips EXIF/GPS metadata.
        transformation: [{ width: 512, height: 512, crop: "fill", gravity: "face" }],
      },
      (err, result) => {
        if (err || !result) return reject(err ?? new Error("Cloudinary upload failed"));
        resolve(result);
      },
    );
    stream.end(buffer);
  });
}

export async function deleteAvatar(publicId: string): Promise<void> {
  assertConfigured();
  await cloudinary.uploader.destroy(publicId, { resource_type: "image" });
}
