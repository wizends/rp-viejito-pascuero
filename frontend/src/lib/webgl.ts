let soporte: boolean | null = null;

/** ¿El navegador puede dibujar WebGL? Se prueba una sola vez y se guarda el resultado. */
export function supportsWebGL(): boolean {
  if (soporte !== null) return soporte;
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    soporte = !!gl;
    // libera el contexto de prueba para no ocupar un slot de GPU
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    soporte = false;
  }
  return soporte;
}
