# Running the local workflow

Build with `pnpm build`. All commands below run through `pnpm vpr`.

1. `init --project <repo>` previews a profile. Review it and use `--apply` to
   write `.vpr/profile.json`. Check commands are executable/argument arrays.
2. `story --db <db> --project-id <profile-project-id> --input <story.json>`
   previews the Story; add `--apply` after review.
3. `task plan --project <repo> --db <db> --story-id <id> --input <plan.json>`
   previews a plan. Add `--apply` to create Tasks in the same BacklogService.
4. `task check --project <repo> --db <db> --task-id <id>` previews the exact
   profile-defined commands. Add `--approve-checks` to run them locally.
5. `task list --project <repo> --db <db>` recovers Stories, Tasks and Runs.
6. Inspect the actual code diff and check evidence, write a review file, then
   `task review --project <repo> --db <db> --run-id <id> --approve-review
   --review-reference <review.md>` explicitly closes the Run and Task.

A plan input has `workflow` and `slices`. Each slice supplies `outcome`,
`acceptanceCriteria`, `demoPath`, `allowedPaths`, `requiredChecks`, `risk`,
`changesPublicApi`, and `dependsOn` (zero-based earlier slice indexes).

Checks default to a 60-second timeout each (profile overrides up to 600 seconds), bounded output, Ctrl+C cancellation and
no shell. Unknown checks/programs fail before a Run starts. Failed checks produce
a FAILED Run; cancelled checks produce CANCELLED. Passing checks reach REVIEW.
Only metadata is persisted; arbitrary command output is discarded. The review
is an explicit human attestation, not an automatic code review or coding agent.

`dashboard --project <repo> --db <db> --project-id <profile-project-id>` opens
a loopback-only read/preview control plane. Browser actions do not execute
checks. Use CLI for execution. Provider-assisted implementation remains a
separate host workflow; this command verifies existing working-tree code.

## Graphify y Archify

```sh
vpr tools doctor --project .
vpr tools graph --project .
vpr tools query --project . --question BacklogService
vpr tools diagram --project . --type architecture --input diagrama.json --out .vpr/diagramas/sistema.html
```

Graphify indexa sólo código mediante AST, sin modelo. Su instalación opcional
necesita Python y uv; no son requisitos del núcleo. Archify genera diagramas
desde especificaciones validadas; usa el skill local o `VPR_ARCHIFY_HOME`.
Si no existe una instalación y se elige en `init --apply`, descarga la versión
MIT 2.16.0 del repositorio oficial, fijada al commit
`c826e6c3a7abad19c0f3cd1ca57207d54b1ad8de`, en `~/.vpr/tools` mediante Git.
No sustituye una instalación existente ni sigue automáticamente `main`.
Los comandos están incluidos en el paquete instalado. La búsqueda consulta el
grafo local mediante recorrido acotado; no consulta un modelo. Pedir a un agente
que analice código o diseñe la especificación del diagrama sí usa ese agente.

## Configurar un proyecto e impedir secretos en commits

```sh
vpr init --project ruta/al/proyecto --integrations husky,graphify,archify --apply
vpr tools doctor --project ruta/al/proyecto
vpr security check --project ruta/al/proyecto
```

`init` detecta tecnologías a partir de archivos locales y conserva el perfil
existente. También admite carpetas sin `package.json`. Si falta una herramienta
opcional o un requisito, lo informa como no disponible. No instala un sustituto
de las herramientas ni cambia un `core.hooksPath` ajeno. Husky requiere un repositorio Git
propio y un gestor Node disponible. La preparación y la búsqueda no llaman a IA.

El pre-commit inspecciona los **blobs preparados**, incluidos archivos nuevos y
renombrados. Bloquea `appsettings*`, archivos de entorno y material de credenciales;
detecta patrones de claves, tokens, contraseñas y URLs con credenciales. Imprime
regla, ruta y línea, sin mostrar el valor sensible. No existe una variable
`ALLOW_SECRETS` que conceda permiso. La detección es heurística y puede requerir
revisión; no garantiza encontrar toda información sensible.

Para permitir una configuración sanitizada se exige una firma Ed25519 del
titular, ligada a repositorio, ruta, SHA-256 del blob y caducidad (máximo 24 h).
El chequeo devuelve una solicitud y su texto exacto para firma; **no firma ni
genera aprobaciones**. La clave privada permanece bajo control del titular.
La clave pública confiable se configura en Git a nivel de sistema, fuera del
repo: `git config --system vpr.securityOwnerKey <archivo-publico-protegido>`.
El titular deposita las firmas en `<git-dir>/vpr-config-approvals.json`, con
formato `{ "approvals": [{ "path": "...", "sha256": "...", "expiresAt": "...", "signature": "base64..." }] }`.
Una aprobación de configuración nunca exime un secreto detectado. Cambiar el
contenido invalida la firma. No guardes claves privadas en el repositorio ni en
variables usadas como autorizaciones del hook.

Los hooks locales pueden omitirse desde Git. Para hacer obligatoria la política
remota hay que activar los checks de CI y la revisión del titular en GitHub;
`CODEOWNERS` por sí solo no activa esas protecciones.

## Protección opcional de Haiku

Por defecto VPR deja pasar los turnos de Haiku, incluidos los de subagentes. Para activar los avisos añade este campo al perfil del proyecto, conservando el resto de sus propiedades.

```json
{
  "haikuGuard": {
    "enabled": true,
    "mode": "warn",
    "compactAt": 90000,
    "autoCompactWindow": 100000,
    "anthropicVersion": "2026-10-21",
    "models": ["haiku"]
  }
}
```

`VPR_HAIKU_GUARD` tiene prioridad sobre la activación del perfil. Usa `0` para desactivar, `warn` para avisar o `block` para bloquear. `1` activa el modo del perfil, que por defecto es `warn`. Reinicia la sesión después de cambiarlo.

En una sesión compatible, el hook envía a `https://api.anthropic.com/v1/messages/count_tokens` el modelo real y el contenido necesario para estimar la petición, incluidos sistema, mensajes y herramientas. Para continuaciones intenta reconstruir el historial del agente correspondiente. El contador usa la autorización bearer del host. El recuento es una llamada de red adicional sin inferencia.

Al alcanzar `compactAt` (inclusive), recibir un 429 o 5xx, fallar la red o faltar contexto verificable, `warn` avisa y permite continuar. `block` detiene la petición o el turno. En cuentas con API key, endpoints alternativos, Bedrock, Vertex o políticas gestionadas, el guard no intenta trasladar credenciales a otro proveedor.

El hook de ajustes reconoce Haiku por el nombre del modelo. Considera el modelo de sesión, modelos presentes en los ajustes, los observados en los pasos y los de la lista opcional `models`. Puedes incluir los identificadores de tus subagentes para que tengan ventana desde la primera lectura. Si faltan, propone `autoCompactWindow` y `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE` (por defecto 100.000 y 90). El porcentaje se calcula con ambos umbrales y afecta a la sesión. Respeta valores existentes y capas gestionadas. Los ajustes son efectivos en memoria y se anuncian una vez en la sesión.

En las pruebas locales del 18 de noviembre de 2026, con la protección de bloqueo, una ejecución completó dos compactaciones y se observó un prompt máximo de 54.391 tokens. Otra petición estimada en 452.168 tokens se detuvo antes de la inferencia. Son observaciones de esa configuración. La compactación puede consumir tokens y el contador del proveedor es una estimación.
