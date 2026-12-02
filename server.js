import "dotenv/config";
import express from "express";
import cors from "cors";
import multer from "multer";
import upload from "./config/upload.js";
import { deleteCover, uploadCover } from "./config/cloudinary.js";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export function createApp({
  uploadImage = uploadCover,
  deleteImage = deleteCover,
} = {}) {
  const app = express();

  app.use(cors());
  app.use(express.json());

  const recipes = [
    {
      id: "r1",
      title: "Roasted Tomato Pasta",
      coverUrl: null,
      coverPublicId: null,
    },
    {
      id: "r2",
      title: "Lemon Rice Bowl",
      coverUrl: null,
      coverPublicId: null,
    },
  ];

  app.get("/health", (req, res) => {
    res.json({ status: "ok", app: "RecipeShelf" });
  });

  app.get("/api/recipes", (req, res) => {
    res.json({ recipes });
  });

  app.get("/api/recipes/:recipeId", (req, res) => {
    const recipe = recipes.find((item) => item.id === req.params.recipeId);

    if (!recipe) {
      return res.status(404).json({ message: "Recipe not found" });
    }

    return res.json({ recipe });
  });

  app.post(
    "/api/recipes/:recipeId/cover",
    (req, res, next) => {
      const recipe = recipes.find((item) => item.id === req.params.recipeId);

      if (!recipe) {
        return res.status(404).json({ message: "Recipe not found" });
      }

      res.locals.recipe = recipe;
      return next();
    },
    upload.single("cover"),
    async (req, res) => {
      const recipe = res.locals.recipe;

      if (!req.file) {
        return res.status(400).json({ message: "Cover image is required" });
      }

      let uploaded;
      try {
        uploaded = await uploadImage(req.file.buffer);
      } catch (error) {
        console.error("Cloudinary cover upload failed:", error);
        return res.status(502).json({ message: "Cover image upload failed" });
      }

      const previousPublicId = recipe.coverPublicId;
      recipe.coverUrl = uploaded.secure_url;
      recipe.coverPublicId = uploaded.public_id;

      if (previousPublicId && previousPublicId !== uploaded.public_id) {
        try {
          await deleteImage(previousPublicId);
        } catch (error) {
          console.error("Cloudinary cover cleanup failed:", error);
          return res.status(502).json({ message: "Previous cover cleanup failed" });
        }
      }

      return res.status(201).json({
        recipeId: recipe.id,
        coverUrl: recipe.coverUrl,
      });
    }
  );

  app.use((error, req, res, next) => {
    if (error instanceof multer.MulterError) {
      if (error.code === "LIMIT_FILE_SIZE") {
        return res.status(413).json({ message: "Cover image is too large" });
      }

      return res.status(400).json({ message: error.message });
    }

    if (error.message === "Unsupported file type") {
      return res.status(400).json({ message: error.message });
    }

    console.error(error);
    return res.status(500).json({ message: "Unexpected server error" });
  });

  return app;
}

const app = createApp();
const port = process.env.PORT || 5000;

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  app.listen(port, () => {
    console.log(`RecipeShelf API running on http://localhost:${port}`);
  });
}
