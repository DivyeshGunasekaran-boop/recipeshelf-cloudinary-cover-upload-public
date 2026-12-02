import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Blob } from "node:buffer";
import { createApp } from "../server.js";

const operations = [];
let uploadCount = 0;
let failUpload = false;
let recipeAtDelete;
let server;
let baseUrl;

const app = createApp({
  uploadImage: async (buffer) => {
    operations.push({ type: "upload", buffer });
    if (failUpload) {
      throw new Error("simulated Cloudinary outage");
    }

    uploadCount += 1;
    return {
      secure_url: `https://res.cloudinary.com/test/image/upload/cover-${uploadCount}.jpg`,
      public_id: `recipeshelf/covers/cover-${uploadCount}`,
    };
  },
  deleteImage: async (publicId) => {
    const response = await fetch(`${baseUrl}/api/recipes/r1`);
    const { recipe } = await response.json();
    recipeAtDelete = recipe;
    operations.push({ type: "delete", publicId });
  },
});

before(async () => {
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

function makeForm({ field = "cover", type = "image/jpeg", size = 4, includeFile = true } = {}) {
  const form = new FormData();
  if (includeFile) {
    form.append(field, new Blob([Buffer.alloc(size, 1)], { type }), "cover");
  }
  return form;
}

async function postCover(recipeId, form) {
  return fetch(`${baseUrl}/api/recipes/${recipeId}/cover`, {
    method: "POST",
    body: form,
  });
}

test("cover upload validates input, uploads, and safely replaces covers", async (t) => {
  await t.test("uploads accepted JPG bytes and persists Cloudinary fields", async () => {
    const response = await postCover(
      "r1",
      makeForm({ size: 4 * 1024 * 1024 })
    );
    const body = await response.json();

    assert.equal(response.status, 201);
    assert.deepEqual(body, {
      recipeId: "r1",
      coverUrl: "https://res.cloudinary.com/test/image/upload/cover-1.jpg",
    });
    assert.deepEqual(operations.map((operation) => operation.type), ["upload"]);
    assert.equal(operations[0].buffer.length, 4 * 1024 * 1024);

    const recipeResponse = await fetch(`${baseUrl}/api/recipes/r1`);
    const { recipe } = await recipeResponse.json();
    assert.equal(recipe.coverUrl, body.coverUrl);
    assert.equal(recipe.coverPublicId, "recipeshelf/covers/cover-1");
  });

  await t.test("accepts PNG", async () => {
    const response = await postCover(
      "r2",
      makeForm({ type: "image/png" })
    );
    assert.equal(response.status, 201);
  });

  await t.test("rejects a different field and invalid MIME type", async () => {
    const wrongField = await postCover(
      "r1",
      makeForm({ field: "image" })
    );
    assert.equal(wrongField.status, 400);

    for (const type of ["image/gif", "image/svg+xml", "application/pdf", "video/mp4"]) {
      const invalidType = await postCover("r1", makeForm({ type }));
      assert.equal(invalidType.status, 400, `Expected ${type} to be rejected`);
    }
  });

  await t.test("rejects files larger than 4 MB", async () => {
    const response = await postCover(
      "r1",
      makeForm({ size: 4 * 1024 * 1024 + 1 })
    );
    assert.equal(response.status, 413);
  });

  await t.test("rejects a missing file", async () => {
    const response = await postCover(
      "r1",
      makeForm({ includeFile: false })
    );
    assert.equal(response.status, 400);
  });

  await t.test("returns 404 for an unknown recipe without uploading", async () => {
    const uploadsBefore = operations.filter((operation) => operation.type === "upload").length;
    const response = await postCover("missing", makeForm());

    assert.equal(response.status, 404);
    assert.equal(
      operations.filter((operation) => operation.type === "upload").length,
      uploadsBefore
    );
  });

  await t.test("returns 502 for Cloudinary upload failure", async () => {
    failUpload = true;
    try {
      const response = await postCover("r1", makeForm());
      assert.equal(response.status, 502);
      assert.deepEqual(await response.json(), {
        message: "Cover image upload failed",
      });
      assert.equal(operations.at(-1).type, "upload");

      const recipeResponse = await fetch(`${baseUrl}/api/recipes/r1`);
      const { recipe } = await recipeResponse.json();
      assert.equal(recipe.coverPublicId, "recipeshelf/covers/cover-1");
    } finally {
      failUpload = false;
    }
  });

  await t.test("saves the new cover before deleting its predecessor", async () => {
    const response = await postCover("r1", makeForm({ type: "image/png" }));
    const body = await response.json();

    assert.equal(response.status, 201);
    assert.deepEqual(body, {
      recipeId: "r1",
      coverUrl: "https://res.cloudinary.com/test/image/upload/cover-3.jpg",
    });
    assert.deepEqual(
      operations.slice(-2).map((operation) => operation.type),
      ["upload", "delete"]
    );
    assert.equal(operations.at(-1).publicId, "recipeshelf/covers/cover-1");
    assert.equal(recipeAtDelete.coverPublicId, "recipeshelf/covers/cover-3");

    const recipeResponse = await fetch(`${baseUrl}/api/recipes/r1`);
    const { recipe } = await recipeResponse.json();
    assert.equal(recipe.coverUrl, body.coverUrl);
    assert.equal(recipe.coverPublicId, "recipeshelf/covers/cover-3");
  });
});
