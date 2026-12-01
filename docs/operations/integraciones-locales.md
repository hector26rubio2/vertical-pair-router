# Graphify y Archify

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

