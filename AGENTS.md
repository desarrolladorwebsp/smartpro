<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Actualizaciones y despliegues de SmartPro

Estas reglas se aplican a cualquier asistente que edite o publique este repositorio.

- Usa exclusivamente el perfil de Vercel **`desarrolladorwebsp-6136`** (Desarrollador Web SP) y el proyecto existente **`smartpro`** del ámbito **`desarrolladorwebsp-6136s-projects`**. El repositorio es `desarrolladorwebsp/smartpro` y el dominio de producción es `smartpro.cl`.
- **Nunca crees equipos, te unas a otros equipos, invites o agregues miembros, habilites asientos ni cambies permisos para desplegar.** Tampoco crees, transfieras o vuelvas a vincular proyectos, cambies de cuenta para sortear un bloqueo ni aceptes cargos. Una autorización para publicar no autoriza estas acciones.
- Antes de publicar, verifica el perfil, el proyecto, el repositorio vinculado, la rama de producción y el dominio. Si el conector no muestra el proyecto, comprueba el acceso existente en el panel con ese mismo perfil. Si falta acceso o no puedes verificar el destino, detente y avisa a Alfredo.
- Para publicar actualizaciones autorizadas, sincroniza con el remoto preservando cambios ajenos, revisa el diff, ejecuta las pruebas pertinentes y usa **`git commit` y `git push`**. Incluye solo los archivos del encargo. Respeta las protecciones de rama y usa PR si corresponde. La integración de GitHub despliega automáticamente al actualizar `main`. No fuerces el push ni inicies un despliegue manual paralelo.
- Comprueba el SHA en GitHub y el despliegue de ese mismo SHA en Vercel. Verifica el estado `READY`, la asignación a `smartpro.cl` y la ruta afectada. Si falla, revisa los registros disponibles y comunica el bloqueo. Distingue entre commit local, push confirmado y producción verificada.

# Medición de SmartPro

Al cambiar o reemplazar una sección o flujo con medición de Meta, usa [smartpro-medicion-meta](.agents/skills/smartpro-medicion-meta/SKILL.md). Conserva el evento en la acción equivalente cuando corresponda y avisa en el resumen si se mantuvo, cambió o quedó pendiente. Es solo informativo y nunca bloquea correcciones ni publicaciones.

# Correos de SmartPro

Al crear o modificar un correo de SmartPro o SmartStudio, aplica el skill [smartpro-correos](skills/smartpro-correos/SKILL.md).

# API pública (`/api/v1`)

Las subpáginas por servicio consumen SmartPro a través de `/api/v1`. Antes de tocar nada bajo
`app/api/v1/` o `lib/api/v1/`, lee [`docs/api/README.md`](docs/api/README.md).

- Toda ruta nueva se monta con `createApiRoute` de `lib/api/v1/handler.ts`, que ya resuelve
  autenticación, firma HMAC, CORS, límite de uso, idempotencia, errores y registro. No escribas
  esa lógica dentro del handler.
- Las respuestas no exponen modelos internos: pasan por `lib/api/v1/presenters.ts`.
- Todo lo que devuelve catálogo se filtra por `client.allowedServiceIds`.
- Cada cambio de contrato se refleja en `lib/api/v1/openapi.ts` y en `docs/api/README.md`.
