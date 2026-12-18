Aquí tienes el workflow minimalista. Lo dividí en los dos escenarios posibles para que veas exactamente qué pasa con los procesos y la memoria en cada caso.

---

### 🟢 Escenario A: La App de Tauri YA está abierta

*(El usuario está usando la PC y abre el navegador)*

```text
[ Navegador (Chrome/Firefox) ]
       │
       │ (1) Lanza proceso con ID de extensión
       ▼
 ┌────────────────────────────────────────┐
 │  Instancia 2 de tu App (Modo Proxy)    │ 
 └────────────────────────────────────────┘
       │
       │ (2) Pregunta: ¿Hay otra instancia? -> SÍ, EXISTE.
       │     Mantiene el STDIN/STDOUT con el navegador.
       ▼
 ┌────────────────────────────────────────┐
 │   Instancia 1 de tu App (La Principal) │ <--- (3) Recibe el JSON por IPC local,
 └────────────────────────────────────────┘          lo procesa y devuelve la respuesta.
       │
       │ (4) Envía respuesta JSON de vuelta
       ▼
 ┌────────────────────────────────────────┐
 │  Instancia 2 de tu App (Modo Proxy)    │
 └────────────────────────────────────────┘
       │
       │ (5) Escribe en STDOUT para el navegador
       ▼
[ Navegador (Chrome/Firefox) ]

 ⚠️ [El usuario cierra el navegador] ──> Matan a la Instancia 2 (Proxy) 💀
                                        La Instancia 1 (Tauri UI) Sigue viva... 🎉

```

---

### 🔴 Escenario B: La App de Tauri ESTÁ CERRADA

*(El navegador se abre por primera vez en el día y despierta a tu app)*

```text
[ Navegador (Chrome/Firefox) ]
       │
       │ (1) Lanza proceso con ID de extensión
       ▼
 ┌────────────────────────────────────────┐
 │   Instancia 1 de tu App (Se crea hoy)  │
 └────────────────────────────────────────┘
       │
       │ (2) Pregunta: ¿Hay otra instancia? -> NO, SOY LA PRIMERA.
       │     Toma control del STDIN/STDOUT del navegador.
       ▼
 ┌────────────────────────────────────────┐
 │          Bootstrapping de Tauri        │ <--- (3) Levanta el Core de Tauri de fondo
 └────────────────────────────────────────┘          (Opcional: oculta la ventana en el Tray).
       │
       │ (4) Procesa el JSON inicial del STDIN
       │ (5) Responde directo al STDOUT del navegador
       ▼
[ Navegador (Chrome/Firefox) ]

 ⚠️ [El usuario cierra el navegador] ──> Pierde el STDOUT/STDIN...
                                        Pero el proceso de Tauri NO muere,
                                        se queda corriendo de fondo en el System Tray. 🔄

```

---

### 🔑 El "Secreto" del Éxito en Rust:

Para que esto funcione de forma minimalista en tu código, el punto de control es el `main()` antes de pasarle el control a Tauri:

```rust
fn main() {
    // 1. Chequear si ya corre el proceso central (IPC Local)
    if let Some(mut stream_a_la_app_principal) = conectar_a_instancia_principal() {
        // [ESCENARIO A]
        // Bucle infinito: leer stdin del navegador -> mandar por stream -> recibir de stream -> escribir stdout.
        puente_native_messaging(stream_a_la_app_principal); 
        return; // El proceso muere acá cuando el navegador cierra el pipe
    }

    // [ESCENARIO B]
    // Si llegó acá, es la instancia principal.
    // Lanza Tauri normalmente y configura un hilo de Tokio para escuchar el IPC local
    // y recibir mensajes de futuras "Instancias 2".
    lanzar_tauri_core();
}

```