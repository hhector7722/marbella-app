/** UI-only recipe photo taken from an authorized database result, never from model text. */
export type RecipeImage = { nombre: string; imagen_detalle_url: string };

export function recipeImageFromResult(value: unknown): RecipeImage | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (row.error || typeof row.nombre !== "string" || !row.nombre.trim() ||
      typeof row.imagen_detalle_url !== "string") return null;
  try {
    const url = new URL(row.imagen_detalle_url);
    if (url.protocol !== "https:" || url.username || url.password) return null;
  } catch {
    return null;
  }
  return { nombre: row.nombre, imagen_detalle_url: row.imagen_detalle_url };
}
