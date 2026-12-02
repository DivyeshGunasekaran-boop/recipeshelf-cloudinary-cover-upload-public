import { v2 as cloudinary } from "cloudinary";

function configureCloudinary() {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
  });
}

export function uploadCover(buffer) {
  configureCloudinary();

  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: "recipeshelf/covers",
        resource_type: "image",
      },
      (error, result) => {
        if (error) {
          reject(error);
        } else if (!result?.secure_url || !result.public_id) {
          reject(new Error("Cloudinary returned an incomplete upload result"));
        } else {
          resolve(result);
        }
      }
    );

    stream.end(buffer);
  });
}

export async function deleteCover(publicId) {
  configureCloudinary();
  return cloudinary.uploader.destroy(publicId, { resource_type: "image" });
}
