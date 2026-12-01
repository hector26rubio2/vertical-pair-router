# Protección opcional de Haiku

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
