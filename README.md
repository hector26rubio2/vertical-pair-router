# Vertical Pair Router

**English summary.** VPR is a local CLI and Claude Code plugin for planning engineering work, running checks and tracking model usage. Haiku context protection is opt-in.

VPR organiza el trabajo de ingeniería en historias, tareas y ejecuciones. El CLI `vpr` y el plugin de Claude Code comparten un registro local de checks, evidencias y consumo por modelo.

## Qué incluye

- Backlog persistente, planificación por fases, revisión y dashboard local.
- Ejecución con los CLI nativos autorizados en el proyecto. Los checks los ejecuta el controlador.
- Comandos de Claude para consultar consumo y ejecutar una tarea JSON.
- Integraciones opcionales con Husky, Graphify y Archify. [Guía de integraciones](docs/operations/local-workflow.md#graphify-y-archify).

## Instalación

Se requiere Node.js >=24.15 y <27. Este comando instala la última versión estable publicada en GitHub. Si ya tienes VPR, vuelve a ejecutarlo para actualizar el CLI y registrar el plugin.

```sh
npm install --global https://github.com/hector26rubio2/vertical-pair-router/releases/latest/download/vertical-pair-router.tgz
vpr plugin install
vpr plugin doctor
```

Reinicia Claude Code después de instalar o actualizar. Para probar desde el repositorio, usa pnpm 11:

```sh
pnpm install --frozen-lockfile
pnpm build
claude --plugin-dir .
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

## Comparativa de consumo

Ensayos del **17 de noviembre de 2026**. Cada estrategia recibió la misma tarea y las mismas pruebas externas dentro de cada nivel. Los USD son estimaciones de referencia con los precios del ensayo. El tiempo abarca la ejecución del agente, sin sumar la comprobación posterior.

| Tarea | Estrategia | Pruebas aprobadas | Tokens totales | Tiempo | USD de referencia |
| --- | --- | ---: | ---: | ---: | ---: |
| Simple · corrección | Sonnet solo | 5/5 | 11.691 | 18 s | 0,0257 |
| Simple · corrección | Sonnet → Haiku | 5/5 | 44.150 | 47 s | 0,0384–0,0387 |
| Simple · corrección | Sonnet → Codex Terra (1) | 2/5 | 87.360 | 35 s | 0,0614 |
| Simple · corrección | Sonnet → Codex Terra (2) | 2/5 | 81.794 | 37 s | 0,0616 |
| Media · caché LRU | Sonnet solo | 4/4 | 16.756 | 23 s | 0,0355 |
| Media · caché LRU | Sonnet → Haiku | 4/4 | 45.036 | 42 s | 0,0414–0,0417 |
| Compleja · refactor | Sonnet solo | 6/6 | 16.040 | 23 s | 0,0462 |
| Compleja · refactor | Opus solo | 6/6 | 28.262 | 40 s | 0,1267 |
| Compleja · refactor | Sonnet → Haiku | 6/6 | 63.373 | 53 s | 0,0470–0,0472 |

Sonnet solo pasó las pruebas con el menor coste registrado entre las estrategias de la tabla en cada tarea. En la corrección simple, los dos intentos con Codex Terra consumieron en conjunto 0,1230 USD de referencia y ambos quedaron en 2/5. La muestra es exploratoria. Falta medir Sonnet → Opus en los tres niveles y Sonnet → Codex Terra en los niveles medio y complejo.

<details>
<summary>Ver tokens y coste por modelo</summary>

| Tarea y estrategia | Modelo | Entrada | Salida | Caché leída | Caché escrita | USD |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| W04 · Sonnet solo | claude-sonnet-5-5 | 6 | 1.483 | 7.682 | 2.520 | 0,0257 |
| W04 · Sonnet → Haiku | claude-sonnet-5-5 | 8 | 1.932 | 14.654 | 3.444 | 0,0346 |
| W04 · Sonnet → Haiku | claude-haiku-5-5 | 6 | 5.579 | 11.353 | 7.174 | 0,0038–0,0041 |
| W04 · Sonnet → Codex Terra (1) | claude-sonnet-5-5 | 8 | 1.699 | 8.968 | 4.017 | 0,0340 |
| W04 · Sonnet → Codex Terra (1) | gpt-6.1-terra | 23.152 | 364 | 49.152 | 0 | 0,0274 |
| W04 · Sonnet → Codex Terra (2) | claude-sonnet-5-5 | 8 | 1.746 | 10.234 | 2.717 | 0,0294 |
| W04 · Sonnet → Codex Terra (2) | gpt-6.1-terra | 28.441 | 376 | 38.272 | 0 | 0,0322 |
| W08 · Sonnet solo | claude-sonnet-5-5 | 8 | 2.117 | 11.339 | 3.292 | 0,0355 |
| W08 · Sonnet → Haiku | claude-sonnet-5-5 | 8 | 2.029 | 15.284 | 3.993 | 0,0378 |
| W08 · Sonnet → Haiku | claude-haiku-5-5 | 6 | 5.265 | 11.752 | 6.699 | 0,0036–0,0039 |
| W06 · Sonnet solo | claude-sonnet-5-5 | 6 | 2.633 | 8.654 | 4.747 | 0,0462 |
| W06 · Opus solo | claude-opus-5-5 | 10 | 3.819 | 18.609 | 5.824 | 0,1267 |
| W06 · Sonnet → Haiku | claude-sonnet-5-5 | 8 | 2.229 | 16.368 | 4.365 | 0,0414 |
| W06 · Sonnet → Haiku | claude-haiku-5-5 | 8 | 8.145 | 21.807 | 10.443 | 0,0056–0,0058 |

</details>

### Tokens, coste y correlación por tarea

![Tokens totales, coste en USD y correlaciones de siete rutas en tres tareas de programación](docs/benchmarks/2026-12-07/codigo-correlacion.png)

**En el piloto P01, Sonnet delegó en Haiku y redujo el coste estimado un 38,7 % aunque multiplicó los tokens por 3,42.** Las dos rutas pasaron los seis checks. Sonnet solo usó 40.688 tokens y costó USD 0,11793. Sonnet → Haiku usó 139.233 tokens y costó USD 0,07220–0,07230. En la caché LRU de la figura, la misma delegación elevó el coste de USD 0,03549 a USD 0,04139–0,04168.

Arriba se leen los tokens y los dólares por entrega aprobada. Abajo se ve si el consumo o el coste de dos rutas tienden a subir y bajar en las mismas tareas. Cada coeficiente de Pearson usa tres pares, por lo que es exploratorio. P01 es un piloto independiente. [Datos de Claude y composiciones](docs/benchmarks/2026-12-07/programacion.csv) · [Contadores de GPT](docs/benchmarks/2026-12-07/codigo-gpt.csv).

Los USD son estimaciones a precios de API. La cuota real de la suscripción queda sin medir. Para Claude se tomó el extremo superior del intervalo histórico, sumando coordinador y ejecutor. Para GPT se aplicaron las tarifas estándar por millón de tokens de entrada ordinaria, entrada en caché y salida, respectivamente. Terra usa 1/0,05/5 USD, Sol 2/0,10/10 USD y Astra 8/0,40/40 USD. El CSV de GPT carece del contador de escrituras de caché, por lo que el cálculo supone cero escrituras facturables. Claude editó archivos en noviembre y GPT los entregó en JSON en diciembre. [Tarifas de OpenAI](https://developers.openai.com/api/docs/pricing) · [Catálogo del ensayo](docs/research/openai-model-price-catalog.json).

### Relación entre tokens, coste y tiempo

![Relación de tokens, coste y segundos del agente en siete rutas y tres tareas](docs/benchmarks/2026-12-07/relacion-tokens-coste-tiempo.png)

Cada tripleta corresponde al mismo intento aprobado. El tiempo excluye los checks externos. La parte inferior muestra la correlación de Pearson entre cada par de métricas dentro de una ruta, con tres tareas por coeficiente. En P01, Sonnet → Haiku estimó un coste 38,7 % menor que Sonnet solo y tardó 90,1 s frente a 41,9 s. [Datos por ejecución y ruta](docs/benchmarks/2026-12-07/relacion-tokens-coste-tiempo.csv).

En Copilot, el perfil propone GPT-6.2 Sol y Astra. VPR consulta el catálogo de la cuenta al conectar y filtra por identificador, política, rol, esfuerzo y cuota observada. Las mediciones GPT de la figura corresponden a Codex. La aceptación y las métricas con una cuenta real de Copilot siguen pendientes.

### Consultas inversas y selección del lector

Para obtener los llamadores indexados de un símbolo, usa `vpr tools callers --project . --symbol <id> --depth 2`. El resultado incluye distancia mínima, archivo y ubicación. Sigue las aristas de llamada directa de Graphify. Un nombre ambiguo devuelve los IDs candidatos. Ejecuta `vpr tools graph --project .` para actualizar el índice.

En `vpr agent run`, una tarea con Graphify habilitado puede indicar `callerSymbol` para recuperar sus llamadores. El campo opcional `graphReaderId` permite ensayar un modelo ligero autorizado con rol de inventario. La vista previa incluye las firmas en `graphRecipes`. Para la selección automática, VPR compara previsiones de USD de referencia por resultado aceptado para la receta completa, con y sin lector. Las muestras de cada receta van en la biblioteca de casos bajo su firma. En ausencia de previsiones comparables conserva la ruta sin lector. Una tarea simple de bajo riesgo con checks puede ir directa por defecto. Una petición explícita de planificación conserva prioridad.

[Benchmarks, correlaciones y árbol de decisión del 7 de diciembre](docs/benchmarks/2026-12-07/README.md).

## Limitaciones

Los contadores cubren la actividad observada en esta máquina. La cuota de una suscripción puede incluir otras máquinas. Los dólares estimados no miden esa cuota. La disponibilidad de modelos depende de la cuenta. Windows cuenta con validación local y la aceptación con una cuenta corporativa de Copilot sigue pendiente. [Resultados y reproducción de benchmarks](docs/operations/resultados-benchmarks.md).
