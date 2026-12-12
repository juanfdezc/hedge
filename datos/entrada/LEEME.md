# Carpeta de entrada de la entidad

Lo que la entidad le pasa a Faro. Faro no se conecta a los bancos ni da de alta a nadie: lee esta carpeta sola.

- **Extractos e informes**: Excel (`.xlsx`), CSV o PDF de cualquier banco, de movimientos o de posiciones. Uno por cliente.
- **`fichas.json`**: la ficha de cada cliente, como la tendría el CRM de la entidad. El fichero manda el nombre y el perfil si los trae; si no, salen de aquí.

```json
{ "clientes": [ { "fichero": "extracto.csv", "nombre": "Ana P.", "perfil": "moderado", "servicio": "no_asesorada" } ] }
```

Perfiles: conservador, moderado, equilibrado, dinamico, agresivo. Servicios: asesorada, no_asesorada, discrecional (si no se dice, asesorada y supuesto).

Si llega otro fichero del mismo cliente (mismo nombre o mismo `alias`), sus datos se ponen al día. El estado de cada fichero se ve en la web, en **Fuentes**, y con `pnpm fuentes`.

## Para la demo

`datos/ejemplos/banco-atlantico-siguiente.csv` es el extracto siguiente de Ana P.: trae un traspaso del Fidelity MSCI World al Vanguard Euro Government Bond. Si Ana ha enviado a su gestor una propuesta con ese traspaso, copia ese fichero encima de `banco-atlantico.csv` y Faro le dirá en el chat que ya está hecho, con las filas del extracto.
