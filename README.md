# Vertical Pair Router

**English summary.** VPR is a local CLI and Claude Code plugin for planning engineering work, running checks and tracking model usage. Haiku context protection is opt-in.

VPR organiza el trabajo de ingeniería en historias, tareas y ejecuciones. El CLI `vpr` y el plugin de Claude Code comparten un registro local de checks, evidencias y consumo por modelo.

## Qué incluye

- Backlog persistente, planificación por fases, revisión y dashboard local.
- Ejecución con los CLI nativos autorizados en el proyecto. Los checks los ejecuta el controlador.
- Comandos de Claude para consultar consumo y ejecutar una tarea JSON.
- Integraciones opcionales con Husky, Graphify y Archify. [Guía de integraciones](docs/operations/local-workflow.md#graphify-y-archify).

## Instalación

Se requiere Node.js >=24.15 y <27. Para probar **los cambios de 0.2.0** desde este repositorio, usa pnpm 11 y Claude Code con soporte para módulos de hooks.

```sh
pnpm install --frozen-lockfile
pnpm build
claude --plugin-dir .
```

La distribución anterior, **0.1.1**, conserva el comportamiento antiguo del guard. Para instalar esa versión:

```sh
npm install --global https://github.com/hector26rubio2/vertical-pair-router/releases/download/v0.1.1/vertical-pair-router-0.1.1.tgz
vpr plugin install
vpr plugin doctor
```

Desde el código fuente usa `pnpm vpr` donde los ejemplos indican `vpr`. Para preparar la distribución local ejecuta `pnpm package:local`. [Instalación y portabilidad](docs/operations/portability.md).

## Uso rápido

```sh
vpr init --project . --interactive
vpr agent run --project . --input tarea.json --preview
vpr use --all --detail
```

Revisa el perfil propuesto y añade `--apply` a `init` para guardarlo y aprovisionar las integraciones elegidas. En Claude, `/vpr-use` muestra la sesión actual y `/vpr-use all detail` desglosa el registro de la máquina. Ejecuta `/vpr-run --preview tarea.json` para ver la propuesta y `/vpr-run tarea.json` para autorizar su ejecución. El paquete incluye un proyecto de ejemplo en `examples/pilot-project`.

## Configuración

El proyecto se configura en `.vpr/profile.json`. Por defecto Haiku y sus subagentes pasan sin recuento remoto, bloqueo ni ajuste de compactación. [Opciones y ejemplos del guard](docs/operations/local-workflow.md#protección-opcional-de-haiku).

| Hook | Efecto en la sesión | Cómo desactivarlo |
| --- | --- | --- |
| `SessionStart` de comando | Ejecuta un script Node local que añade al contexto el estado del perfil y los nombres de los checks. | Desactiva el plugin o inicia Claude sin cargarlo. |
| `session.start` | Registra los comandos, recupera mediciones pendientes e identifica la cuenta con `claude auth status`. Con el guard activo comprueba compatibilidad y anuncia los ajustes. | `VPR_CAPTURE_DISABLED=1` desactiva el recolector. `VPR_HAIKU_GUARD=0` desactiva el guard. |
| `turn.step`, `session.end` | Guarda contadores en el almacén local de Claude y los transfiere al ledger cada ocho pasos y al cierre. | `VPR_CAPTURE_DISABLED=1`. |
| `session.measure` | Guarda localmente las ventanas de cuota observadas si se identificó la cuenta. | `VPR_CAPTURE_DISABLED=1`. |
| `settings.read`, `http.fetch` | Con el guard activo, completa ajustes de compactación ausentes y puede enviar el contexto pendiente al contador de Anthropic. | `VPR_HAIKU_GUARD=0`. |
| `command.run` | `/vpr-use` muestra métricas en pantalla. `/vpr-run` inicia el flujo solicitado, que puede llamar a proveedores. | Se ejecutan al invocarlos. Desactiva el plugin para retirar los comandos. |

El ledger está en `~/.vpr/usage`. Guarda contadores e identificadores locales y omite prompts, respuestas, código y credenciales. Para consultar desde la terminal sin sondear la cuota de Codex, usa `vpr use --all --offline`. Las integraciones seleccionadas en `init --apply` pueden descargar herramientas.

### Compatibilidad

| Cuenta o proveedor de Claude Code | Comportamiento |
| --- | --- |
| Suscripción con autorización bearer y API directa de Anthropic | El guard opcional puede usar `count_tokens`. |
| API key u otra autorización | Con el guard desactivado, el plugin deja pasar Haiku. En `warn` avisa si la autorización es incompatible. |
| Bedrock, Vertex o URL alternativa | El guard omite el contador de Anthropic. En `warn` la sesión continúa. |
| Empresa con políticas gestionadas | El guard respeta las políticas. Si detecta ajustes gestionados, trata el contexto como no verificable. |

En `block`, un contexto sin verificar puede detener el turno Haiku. La tabla describe el **plugin instalado en Claude**. Los workers iniciados por `vpr agent run` usan la suscripción nativa y los permisos de su perfil. [Configuración de proveedores](docs/operations/pilot-and-release.md).

## Limitaciones

Los contadores cubren la actividad observada en esta máquina. La cuota de una suscripción puede incluir otras máquinas. Los dólares estimados no miden esa cuota. La disponibilidad de modelos depende de la cuenta. Windows cuenta con validación local y la aceptación con una cuenta corporativa de Copilot sigue pendiente. [Resultados y reproducción de benchmarks](docs/operations/resultados-benchmarks.md).
