# Resultados y reproducción de benchmarks

VPR organiza trabajo de ingeniería con Stories, Tasks, Runs, checks y evidencia
local. Incluye un CLI y un plugin de Claude Code. La ejecución Claude está
probada localmente. Codex ya corrigió un archivo en una copia aislada y pasó sus
cinco casos de aceptación. Sonnet→Codex Terra y Sonnet→Codex Sol también aprobaron
los nueve criterios externos, regresiones y compilación del caso real Finanzas;
Sol conservó un hallazgo medio y no se recomienda como caso positivo de routing.
La aceptación de Copilot con cuenta corporativa sigue pendiente.
Su adaptador utiliza el SDK oficial 2.0.1 y CLI 1.0.114; el arranque y consulta
de cuenta se comprobaron sin inferencia, con cero modelos habilitados en esta cuenta.

## Medición de tokens

Recolectar y mostrar contadores es procesamiento local sin inferencia. Ejecutar
agentes sí consume tokens. Las métricas conservan su fuente; lo no observado
es `unavailable`. La comparación usa la misma tarea, commit y aceptación. Para
comparar estrategias se declaran sus modelos y roles y se contabiliza todo el
árbol, incluyendo preparación de contexto, orquestación, subtareas y reintentos.
Un control del efecto del contexto mantiene el mismo modelo en ambos brazos.
Un ensayo controlado Sonnet solo frente a Sonnet coordinador + un Haiku logró
menor costo de referencia, con más tokens y mayor tiempo. No demuestra ahorro
general ni facturación de una suscripción.

El dashboard permite **Actualizar consumo nativo** y alternar entre cuenta/modelo
y ejecución/fase, con entradas, salidas, caché, USD y tiempo hasta el recibo.
Lee el mismo registro local que `vpr use all --detail`; no llama a modelos ni
mezcla cuentas distintas. Los registros anteriores a la activación y los de
otras máquinas no se reconstruyen automáticamente.

Los ensayos ampliados cubren conflictos de código, requerimientos, diagnóstico
y corrección de bugs, inicialización offline, refactor estructural, análisis de
proyecto y caché LRU. Se conservan intentos fallidos y correcciones del banco de
pruebas sin volver a ejecutar el modelo. Los datos locales están en
`.vpr/benchmarks/`; se excluyen de Git. Una prueba acotada no demuestra ahorro
general ni sustituye una evaluación en proyectos grandes.

```sh
pnpm vpr models plan --project . --input .vpr/workflow-request.json
```

Este comando consulta casos locales de `.vpr/benchmarks/workflow-cases.json`
sin inferencia. Sólo compara casos con el mismo tipo, firma de tarea,
complejidad, riesgo, proveedor, modelos y esfuerzo; exige tres casos por alternativa y
calidad suficiente antes de emitir una previsión por costo del flujo completo.
Incluye fallos y reintentos. Sin evidencia suficiente usa reglas configuradas y
no presenta el resultado como el modelo más barato demostrado. La disponibilidad
del archivo de solicitud es declarada por el llamante; no es un sondeo en vivo.
Invocarlo dentro de un chat no elimina los tokens que ese chat ya recibió.

El puente experimental Claude→Codex comprobó la llamada MCP y devolvió
contadores de ambas sesiones. Los intentos bloqueados de escritura se conservan
y no cuentan como implementación completada ni ahorro. El CLI oficial independiente
de Codex resolvió el arranque en Windows y superó el piloto de edición de archivos.
Copilot no se ejecutó con una cuenta real. No se usan
claves API ni se extraen credenciales para aprovechar una suscripción.

El objetivo predeterminado de la entrevista es `reference-cost`: compara el
valor de referencia por tarea aprobada según la
[tabla oficial por modelo](https://platform.claude.com/docs/es/about-claude/pricing),
separando entrada, salida y caché. Incluye Fable 5.2, Opus 5.5, Sonnet 5.5 y
los dos niveles de contexto de Haiku 5.5. Esto no cambia cómo pagas tu suscripción.

El objetivo opcional `subscription-quota` compara cuota observada por resultado aceptado,
incluidos fallos y reintentos. No convierte dólares API en cuota. La selección
por reglas y la lectura de contadores no llaman a modelos; las instrucciones
del plugin que se envían al agente sí forman parte de su contexto y consumo.

```sh
pnpm vpr models subscriptions --detect --provider claude
pnpm vpr models subscriptions --plan codex-business-standard
pnpm vpr models quota --input observaciones.json
```

`init --interactive` detecta el plan mediante el estado público de Claude Code
y permite corregirlo. Si el host no lo expone, el usuario elige el plan; un plan
desconocido conserva cuota y precio como no disponibles. No se fija Claude Pro
para todos los usuarios ni se leen credenciales. El catálogo fechado incluye
planes Claude, Codex Business Standard y Copilot, con fuentes oficiales y
vencimiento. No es un catálogo exhaustivo de todos los contratos empresariales.

En Claude Pro el precio publicado es USD 20/mes o USD 200/año; no hay una tarifa
pública fija de cuota por millón de tokens de Haiku/Sonnet. Sus límites dependen
del modelo, esfuerzo y contexto. Consulta [precios](https://claude.com/pricing)
y [límites de uso](https://support.claude.com/en/articles/11647753-how-do-usage-and-length-limits-work).
Codex también distingue cuota incluida y créditos comprados; consulta sus
[límites y precios](https://learn.chatgpt.com/docs/pricing).

Las observaciones contienen `before` y `after` con `bucketId` anónimo,
`planId`, `resetAt`, `observedAt`, `usedPercent` y `source`
(`provider_reported` o `user_reported`), además de `isolated: true` sólo si no
hubo otra actividad. Deben pertenecer al mismo límite y periodo. El medidor
rechaza reinicios, actividad concurrente y cero visible por redondeo. El panel
muestra las observaciones ligadas a cada Run; no tiene aún lectura automática
universal del porcentaje restante de todos los proveedores.

Desde el repositorio, para un piloto real separado de la misma API HTTP/SQLite,
con Sonnet solo frente a Sonnet que delega en un único Haiku:

```sh
pnpm build
pnpm package:local
node tools/experiments/benchmark-orchestrated-project.mjs --approve-provider
node tools/experiments/report-orchestrated-project.mjs --report .tmp/delegation-pilot-<id>/report.json
```

Los roles se pueden intercambiar o configurar con IDs completos. Por ejemplo,
para añadir Haiku como orquestador y Sonnet como ejecutor al mismo piloto:

```sh
node tools/experiments/benchmark-orchestrated-project.mjs --approve-provider --resume .tmp/delegation-pilot-<id> --coordinator-model claude-haiku-5-5 --executor-model claude-sonnet-5-5
```

La reanudación conserva los brazos aceptados y rechaza sobrescribir intentos
incompletos. Verifica los modelos realmente observados y mantiene separados
los roles. Si ambos roles usan el mismo modelo, los contadores agregados se
etiquetan como roles combinados; no se inventa un reparto por agente.

Este comando consume la suscripción nativa de Claude Code. Conserva proyectos
y recibos de consumo en `.tmp/delegation-pilot-*`; no publica ni usa API keys.
Carga la copia empaquetada del plugin para que el proyecto no quede dentro de
la carpeta protegida del propio plugin. Una ejecución por variante es exploratoria:
no demuestra ahorro general ni cuánto más durará una suscripción.

El coordinador tiene sólo lectura y delegación; el ejecutor tiene lectura y
edición. El informe verifica una llamada `Agent` real a Haiku y ausencia de
ediciones del coordinador. Usa `result.modelUsage` para incluir a los subagentes;
`result.usage` contiene sólo el bucle principal y no se suma otra vez.
Desglosa conteos y dólares por entrada, salida, lectura/escritura de caché,
modelo, rol y total. Registra tiempos de API, trabajo del subagente, cierre y
checks por separado. No atribuye tokens exactos a archivos cuando el host no
expone ese dato.

Si las pruebas propias de la línea base fallan por la limpieza del SQLite,
`node tools/experiments/repair-pilot-baseline.mjs --approve-provider --report <report.json>`
permite una corrección con el mismo Sonnet. Sus tokens y costos quedan añadidos
al informe; volver a ejecutar el generador de resumen recalcula los totales.
El antiguo `benchmark-project.mjs` es un control con el mismo modelo, sin
delegación; no debe presentarse como prueba del orquestador.

