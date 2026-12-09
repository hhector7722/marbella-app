import assert from "node:assert/strict";
import { test } from "node:test";
import { recipeImageFromResult } from "./recipe-image.ts";

test("only valid successful recipe results produce UI images", () => {
  const valid = { nombre:"Sangría", imagen_detalle_url:"https://example.test/foto.jpg" };
  assert.deepEqual(recipeImageFromResult(valid), valid);
  for (const invalid of [null, {}, {...valid,error:"sin permiso"}, {...valid,imagen_detalle_url:null}, {...valid,imagen_detalle_url:"javascript:alert(1)"}]) {
    assert.equal(recipeImageFromResult(invalid),null);
  }
});
