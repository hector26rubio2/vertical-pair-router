# Qué ruta gasta menos por tarea

## Programación

El 7 de diciembre de 2026, GPT-6.1 Terra, GPT-6.2 Sol y GPT-6.2 Astra aprobaron los 5 checks externos de W04 (corrección), los 4 de W08 (caché LRU) y los 6 de W06 (refactor), además de sus propios tests. Terra consumió menos tokens en las tres tareas. Cada combinación se ejecutó una vez con el CLI de Codex y esfuerzo solicitado bajo. Los IDs de modelo son los solicitados al CLI. Los contadores proceden del recibo de cada turno.

| Tokens por entrega aprobada | W04 · simple | W08 · media | W06 · compleja |
|---|---:|---:|---:|
| GPT-6.1 Terra | 16.656 | 17.094 | 17.770 |
| GPT-6.2 Sol | 18.252 | 18.775 | 19.919 |
| GPT-6.2 Astra | 18.129 | 18.589 | 19.688 |

Cada modelo recibió los mismos archivos iniciales y requisitos de la suite de workflows. Entregó los archivos en JSON desde una sesión de solo lectura. El controlador materializó la respuesta en un directorio temporal y ejecutó la aceptación externa y los tests de la entrega. Los checks externos se mantuvieron fuera del directorio de trabajo del modelo. El CSV conserva entrada, salida, caché, tiempo, calidad y estado. El total incluye la caché leída dentro de la entrada. [Datos de código GPT](codigo-gpt.csv).

![Tokens y correlación entre Claude y GPT en programación](codigo-correlacion.png)

Los resultados Claude son del 17 de noviembre. Esas sesiones editaron archivos con herramientas del agente. Ambas campañas usan los mismos tres problemas y checks externos, pero difieren en la forma de entregar el código, las versiones, la caché y el momento. La correlación muestra cuánto se parecen los cambios de consumo entre tareas. Con tres pares, una sola tarea puede dominar el coeficiente. La correlación no establece cuál ruta tiene menor coste.

![Coste de referencia de los flujos históricos](coste.png)

En los cuatro flujos del gráfico, las doce entregas pasaron sus respectivos checks. Haiku solo registró los menores USD de referencia por entrega en las tres tareas. Sonnet solo usó menos tokens que Haiku en las tres. Las estimaciones usan el extremo superior del intervalo de precios histórico. No hay una tarifa de referencia local para las versiones 6.2 de Astra y Sol. La cuota de una suscripción tampoco se puede derivar de estos totales.

El CSV histórico conserva las 119 filas de ejecución total del informe local, con 68 aceptadas y 51 incompletas. Los fallos con telemetría ausente no deben interpretarse como trabajo gratuito. El coste graficado es por intento aprobado en estas tres tareas, no un pronóstico de producción. [Histórico de ejecuciones](programacion.csv).

## Búsqueda inversa

Se ensayaron una consulta directa, otra a distancia exactamente dos y otra con ciclo y atajo. El oráculo comparó el conjunto de letras con la respuesta esperada según la distancia mínima. Las cinco rutas acertaron las tres consultas. La ruta local devolvió A y C, D, y E y F, respectivamente, con cero tokens de inferencia. El tiempo de crear y mantener el índice queda fuera de esa métrica.

![Consumo de los modelos y pares de modelos](consultas.png)

Se realizaron nueve llamadas individuales y seis revisiones. Cada revisor recibió el mismo problema y la respuesta real del primer modelo. Cada composición contabiliza ambas fases. Reutilizar la primera respuesta permite comparar el valor añadido de la revisión y hace que las observaciones estén relacionadas. La prueba mide resolución y revisión sobre grafos pequeños suministrados en el prompt. El valor de un lector que comprima un grafo grande para una tarea de código sigue pendiente de medición con Claude autenticado. [Datos de consultas](consultas.csv).

![Correlaciones y número de tareas compartidas](correlacion.png)

La matriz histórica usa la mediana por tarea y estrategia de los intentos aprobados con tokens positivos. Cada celda usa la intersección de tareas. Un guion indica menos de tres pares o falta de variación. Los resultados incompletos se conservan en el CSV y quedan fuera de esta correlación de entregas aprobadas.

## Decisión operativa

[Explorar la selección de ruta](rutas.html). El contenido del diagrama está en español y los controles del visor están en inglés.

```mermaid
flowchart TD
  A{¿Solo se necesitan los llamadores de un símbolo?}
  A -->|Sí · tools callers| B[Recorrer aristas calls entrantes y devolver distancias localmente]
  A -->|Trabajo con agente| C{¿Hay una ruta permitida y modelos elegibles?}
  C -->|No| D[Bloquear sin inferencia]
  C -->|Sí| E{¿Hay evidencia comparable de coste y calidad?}
  E -->|Sí| F[Elegir por USD del flujo completo por resultado aceptado]
  E -->|No| G[Aplicar rol, complejidad, riesgo y necesidad de plan]
  G --> H[Simple y bajo riesgo con checks admite ejecución directa]
  G --> I[Media requiere capacidad estándar o evidencia para un modelo inferior]
  G --> J[Compleja o alto riesgo exige mayor capacidad para el plan]
  F --> K{¿Usar lector del grafo?}
  H --> K
  I --> K
  J --> K
  K -->|Explícito o con previsión inferior comparable| L[Lector ligero con datos disponibles → resumen acotado]
  K -->|Sin evidencia o sin datos| M[Pasar las pistas locales disponibles]
  L --> N[Ejecutar las fases elegidas]
  M --> N
  N --> O[Si hubo escritura, correr checks externos y permitir hasta una reparación]
```

La previsión requiere al menos tres casos por alternativa comparable y una tasa de aceptación mínima del 80 %. El coste incluye los intentos fallidos. Las reglas respetan los modelos verificados, las restricciones de rol, la capacidad declarada y la configuración del proyecto. Una tanda exploratoria por nivel no basta para cambiar automáticamente de proveedor. Los resultados nuevos no se importaron como evidencia de producción.

### Reproducción

Desde la raíz del repositorio, en PowerShell 7, estas órdenes compilan el CLI y prueban las tres consultas locales. El modificador opcional `-RunProviders` repite las 15 llamadas de Codex con la cuenta activa.

```powershell
pnpm build
./tools/experiments/benchmark-inverse-calls.ps1
```

Para usar un índice del proyecto y revisar una ruta antes de ejecutarla:

```powershell
pnpm vpr tools callers --project . --symbol hooks_scripts_session_start_isrecord --depth 2
pnpm vpr agent run --project . --input tarea.json --preview
```

El índice disponible al probar devolvió `readProfile()` como llamador de `isRecord` en el hook de inicio. El perfil local inspeccionado permite Claude y herramientas locales, tiene el shell desactivado y requiere habilitar Graphify para inyectar el grafo en tareas de agente. Las pruebas de proveedores se ejecutaron en directorios temporales independientes. La sesión de Claude estaba vencida. El nuevo intento W04 con Haiku quedó incompleto y se excluyó de los gráficos de rendimiento.
